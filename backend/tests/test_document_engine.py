import io
import shutil
from pathlib import Path
from unittest.mock import patch

import pymupdf
import pytest
from PIL import Image, ImageDraw
from sqlalchemy import select
from sqlalchemy.orm import Session

from prepdesk.core.config import get_settings
from prepdesk.documents.answer_key_parser import AnswerKeyParser
from prepdesk.documents.answer_matcher import AnswerMatcher
from prepdesk.documents.pdf_extractor import extract_pdf_pages
from prepdesk.documents.question_parser import QuestionExtractionEngine
from prepdesk.documents.structure_analyzer import DocumentStructureAnalyzer
from prepdesk.models.content import ProcessingJob, Question, QuestionPaper
from prepdesk.worker import process_pending_jobs, recover_interrupted_jobs

PASSWORD = "StrongPass1!"


def _find_devanagari_font() -> str | None:
    for candidate in (
        Path("/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf"),
        Path("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf"),
        Path("C:/Windows/Fonts/Nirmala.ttc"),
        Path("C:/Windows/Fonts/mangal.ttf"),
    ):
        if candidate.is_file():
            return str(candidate)
    return None


def _build_text_pdf(pages_lines: list[list[str]], *, use_devanagari_font: bool = False) -> bytes:
    doc = pymupdf.open()
    fontfile = _find_devanagari_font() if use_devanagari_font else None
    fontname = "deva" if fontfile else "helv"

    for lines in pages_lines:
        page = doc.new_page(width=595, height=842)
        if fontfile:
            page.insert_font(fontname=fontname, fontfile=fontfile)
        y = 56.0
        for line in lines:
            page.insert_text((48.0, y), line, fontsize=11, fontname=fontname)
            y += 18.0
    data = doc.tobytes()
    doc.close()
    return data


def _build_scanned_pdf(lines: list[str]) -> bytes:
    img = Image.new("RGB", (1200, 1600), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    y = 80
    for line in lines:
        draw.text((70, y), line, fill=(0, 0, 0))
        y += 45
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_image(pymupdf.Rect(20, 20, 575, 822), stream=buf.getvalue())
    data = doc.tobytes()
    doc.close()
    return data


def _build_diagram_pdf() -> bytes:
    diagram = Image.new("RGB", (240, 140), color=(240, 244, 255))
    draw = ImageDraw.Draw(diagram)
    draw.rectangle([20, 20, 220, 120], outline=(29, 78, 216), width=4)
    draw.line([20, 120, 120, 30, 220, 120], fill=(220, 38, 38), width=3)
    buf = io.BytesIO()
    diagram.save(buf, format="PNG")

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((48, 60), "SSC CGL 2024 Geometry Mock", fontsize=13)
    page.insert_text((48, 95), "1. Look at the triangle diagram shown below and find x:", fontsize=11)
    page.insert_image(pymupdf.Rect(48, 115, 288, 255), stream=buf.getvalue())
    page.insert_text((48, 275), "(A) 30 deg  (B) 45 deg  (C) 60 deg  (D) 90 deg", fontsize=11)
    page.insert_text((48, 320), "Answer Key", fontsize=12)
    page.insert_text((48, 342), "1. C", fontsize=11)
    data = doc.tobytes()
    doc.close()
    return data


@pytest.fixture
def isolated_storage(tmp_path, monkeypatch):
    storage_path = tmp_path / "storage"
    monkeypatch.setenv("STORAGE_DIR", str(storage_path))
    monkeypatch.setenv("PROCESSING_MODE", "inline")
    get_settings.cache_clear()
    yield storage_path
    get_settings.cache_clear()


async def _register_and_auth(client, email: str, name: str = "Student") -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"full_name": name, "email": email, "password": PASSWORD},
    )
    assert resp.status_code == 201
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.anyio
async def test_fixture_1_and_3_text_pdf_end_answer_key_review_and_ownership(
    client, engine, isolated_storage
) -> None:
    pdf_bytes = _build_text_pdf(
        [
            [
                "UPSC Prelims 2025 Practice Set",
                "General Instructions",
                "Each question carries 2 marks. Negative marking of 0.5 marks.",
                "Section A - General Studies",
                "1. What is the capital of India?",
                "(A) Mumbai",
                "(B) New Delhi",
                "(C) Kolkata",
                "(D) Chennai",
                "2. Which river flows through Varanasi?",
                "(A) Yamuna  (B) Ganga  (C) Godavari  (D) Narmada",
            ],
            [
                "Answer Key",
                "1. B",
                "Question 2 — Correct Option B",
            ],
        ]
    )

    async with client:
        owner_headers = await _register_and_auth(client, "owner@example.com", "Owner User")
        other_headers = await _register_and_auth(client, "other@example.com", "Other User")

        upload = await client.post(
            "/api/v1/documents/upload",
            headers=owner_headers,
            files={"file": ("../evil/path/upsc_test.pdf", pdf_bytes, "application/pdf")},
        )
        assert upload.status_code == 201
        doc_data = upload.json()
        doc_id = doc_data["id"]
        assert doc_data["original_filename"] == "upsc_test.pdf"

        # Verify file was stored privately under UUID key (not filename)
        stored_pdf = isolated_storage / "documents" / doc_id / "source.pdf"
        assert stored_pdf.is_file()

        # Verify extracted paper & questions persisted in DB
        detail = await client.get(f"/api/v1/documents/{doc_id}", headers=owner_headers)
        assert detail.status_code == 200
        detail_json = detail.json()
        assert detail_json["exam_name"] == "UPSC"
        assert detail_json["exam_year"] == 2025
        assert detail_json["questions_count"] == 2
        assert detail_json["marking_scheme"]["correct_marks"] == 2.0
        assert detail_json["marking_scheme"]["wrong_penalty"] == 0.5

        status_resp = await client.get(f"/api/v1/documents/{doc_id}/processing-status", headers=owner_headers)
        assert status_resp.status_code == 200
        assert status_resp.json()["job"]["status"] in {"completed", "needs_review"}

        q_resp = await client.get(f"/api/v1/documents/{doc_id}/questions", headers=owner_headers)
        assert q_resp.status_code == 200
        items = q_resp.json()["items"]
        assert len(items) == 2
        assert items[0]["source_question_number"] == 1
        assert items[0]["candidate_option_number"] == 1  # B
        assert items[0]["answer_source_page"] == 2
        assert items[0]["verified_option_number"] is None  # not verified until review
        assert items[1]["candidate_option_number"] == 1  # B from Format B

        # Ownership protection: another student cannot view, patch, or delete
        for method, url in [
            ("GET", f"/api/v1/documents/{doc_id}"),
            ("GET", f"/api/v1/documents/{doc_id}/processing-status"),
            ("GET", f"/api/v1/documents/{doc_id}/questions"),
            ("POST", f"/api/v1/documents/{doc_id}/review/complete"),
            ("DELETE", f"/api/v1/documents/{doc_id}"),
        ]:
            denied = await client.request(method, url, headers=other_headers)
            assert denied.status_code == 404

        # Student edits Q1 text and verifies answer; original raw_extracted stays intact
        q1_id = items[0]["id"]
        patched = await client.patch(
            f"/api/v1/documents/{doc_id}/questions/{q1_id}",
            headers=owner_headers,
            json={
                "question_en": "Which city is the capital of India?",
                "verified_option_number": 1,
                "answer_status": "verified",
            },
        )
        assert patched.status_code == 200
        patched_json = patched.json()
        assert patched_json["question_en"] == "Which city is the capital of India?"
        assert patched_json["verified_option_number"] == 1
        assert patched_json["raw_extracted"]["question_text"] == "What is the capital of India?"

        # Complete review -> publishes and preserves verified answers
        completed = await client.post(
            f"/api/v1/documents/{doc_id}/review/complete",
            headers=owner_headers,
            json={"accept_matched_candidates": True},
        )
        assert completed.status_code == 200
        assert completed.json()["status"] == "published"
        assert completed.json()["verified_answers_count"] == 2

        # Delete document cleans DB and private storage
        deleted = await client.delete(f"/api/v1/documents/{doc_id}", headers=owner_headers)
        assert deleted.status_code == 200
        assert not (isolated_storage / "documents" / doc_id).exists()


@pytest.mark.anyio
async def test_fixture_2_scanned_pdf_ocr_flow_and_text_skips_ocr(tmp_path, isolated_storage) -> None:
    scanned_pdf = _build_scanned_pdf(
        [
            "1. Which planet is known as the Red Planet?",
            "(A) Venus",
            "(B) Mars",
            "(C) Jupiter",
            "(D) Saturn",
            "Answer Key",
            "1. B",
        ]
    )
    scanned_path = tmp_path / "scanned.pdf"
    scanned_path.write_bytes(scanned_pdf)

    text_pdf = _build_text_pdf(
        [
            [
                "1. Which planet is closest to the Sun? " + ("detail " * 8),
                "(A) Mercury (B) Venus (C) Earth (D) Mars",
            ]
        ]
    )
    text_path = tmp_path / "text.pdf"
    text_path.write_bytes(text_pdf)

    # Text PDF must NOT trigger OCR
    with patch("prepdesk.documents.pdf_extractor._run_ocr_on_page") as mock_ocr:
        text_pages = extract_pdf_pages(text_path, get_settings())
        assert len(text_pages) == 1
        assert text_pages[0].ocr_used is False
        mock_ocr.assert_not_called()

    # Scanned PDF MUST trigger OCR (use real tesseract when present; otherwise verify OCR invocation/fallback)
    if shutil.which("tesseract"):
        scanned_pages = extract_pdf_pages(scanned_path, get_settings())
        assert scanned_pages[0].ocr_used is True
        assert len(scanned_pages[0].text.strip()) > 15
    else:
        with patch(
            "prepdesk.documents.pdf_extractor.pytesseract.image_to_string",
            return_value="1. Which planet is known as the Red Planet?\n(A) Venus\n(B) Mars\n(C) Jupiter\n(D) Saturn\nAnswer Key\n1. B",
        ) as mock_tess:
            scanned_pages = extract_pdf_pages(scanned_path, get_settings())
            assert mock_tess.called
            assert scanned_pages[0].ocr_used is True
            structure = DocumentStructureAnalyzer().analyze(scanned_pages)
            questions = QuestionExtractionEngine().extract(scanned_pages, structure)
            entries = AnswerKeyParser().extract(scanned_pages, structure)
            matches, _ = AnswerMatcher().match_all(questions, entries)
            assert len(questions) == 1
            assert matches[0].candidate_option_number == 1


@pytest.mark.anyio
async def test_fixture_4_5_6_9_explanations_missing_ambiguous_noncontinuous_and_passages(
    client, isolated_storage
) -> None:
    # Fixture 4 (explanations + Format D) + Fixture 9 (non-continuous 1, 3, 7 + passage + 5 options)
    pdf_explanations = _build_text_pdf(
        [
            [
                "Directions (Q. 1-3): Read the passage carefully.",
                "India launched Chandrayaan-3 to explore the lunar south pole.",
                "1. Which mission explored the lunar south pole?",
                "(A) Aditya  (B) Chandrayaan-3  (C) Mangalyaan  (D) Gaganyaan  (E) None of these",
                "3. Assertion (A): Moon has lower gravity than Earth.",
                "Reason (R): Moon has smaller mass.",
                "(A) Both A and R are true",
                "(B) Only A is true",
                "(C) Only R is true",
                "(D) Neither is true",
                "7. What is 15 * 3 + 5?",
                "(A) 45  (B) 50  (C) 55  (D) 60",
            ],
            [
                "Hints & Solutions",
                "1. Option (2) is correct. Chandrayaan-3 landed near the south pole.",
                "Sol. 3: (A) Both assertion and reason are correct.",
                "7. B Explanation: 15 * 3 = 45 and 45 + 5 = 50.",
            ],
        ]
    )

    # Fixture 5: Missing answer key -> must NOT fabricate answers
    pdf_missing_key = _build_text_pdf(
        [
            [
                "1. Who wrote the Indian National Anthem?",
                "(A) Bankim Chandra  (B) Rabindranath Tagore  (C) Sarojini Naidu  (D) Iqbal",
                "2. Incomplete question without options",
            ]
        ]
    )

    # Fixture 6: Ambiguous answer matching (Set A vs Set B conflict without question set tag)
    pdf_ambiguous = _build_text_pdf(
        [
            [
                "1. What is the boiling point of water at sea level?",
                "(A) 90 C  (B) 100 C  (C) 110 C  (D) 120 C",
            ],
            [
                "Answer Key",
                "Set A",
                "1. B",
                "Set B",
                "1. C",
            ],
        ]
    )

    async with client:
        headers = await _register_and_auth(client, "fixtures@example.com", "Fixture Tester")

        # Explanations + non-continuous + 5 options + passage
        r1 = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("exp_noncont.pdf", pdf_explanations, "application/pdf")},
        )
        assert r1.status_code == 201
        q1 = (await client.get(f"/api/v1/documents/{r1.json()['id']}/questions", headers=headers)).json()["items"]
        assert [item["source_question_number"] for item in q1] == [1, 3, 7]
        assert len(q1[0]["options"]) == 5
        assert "Chandrayaan-3" in (q1[0]["passage_text"] or "")
        assert q1[0]["candidate_option_number"] == 1
        assert "south pole" in (q1[0]["explanation_en"] or "")
        assert q1[1]["question_type"] == "assertion_reason"
        assert q1[1]["candidate_option_number"] == 0
        assert q1[2]["candidate_option_number"] == 1
        assert "45 + 5 = 50" in (q1[2]["explanation_en"] or "")

        # Missing answer key + missing options
        r2 = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("missing_key.pdf", pdf_missing_key, "application/pdf")},
        )
        assert r2.status_code == 201
        q2 = (await client.get(f"/api/v1/documents/{r2.json()['id']}/questions", headers=headers)).json()["items"]
        assert len(q2) == 2
        assert q2[0]["candidate_option_number"] is None
        assert q2[0]["verified_option_number"] is None
        assert q2[0]["answer_source"] == "missing"
        assert "missing_answer_key" in q2[0]["warnings"]
        assert q2[0]["verification_status"] == "needs_review"
        assert "missing_options" in q2[1]["warnings"]

        # Ambiguous answer key
        r3 = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("ambiguous.pdf", pdf_ambiguous, "application/pdf")},
        )
        assert r3.status_code == 201
        q3 = (await client.get(f"/api/v1/documents/{r3.json()['id']}/questions", headers=headers)).json()["items"]
        assert len(q3) == 1
        assert q3[0]["candidate_option_number"] is None
        assert q3[0]["answer_source"] == "ambiguous"
        assert "ambiguous_answer_match" in q3[0]["warnings"]
        assert q3[0]["verification_status"] == "needs_review"


@pytest.mark.anyio
async def test_fixture_7_question_images_cropped_and_authenticated(client, isolated_storage) -> None:
    pdf_bytes = _build_diagram_pdf()
    async with client:
        owner_headers = await _register_and_auth(client, "imgowner@example.com")
        other_headers = await _register_and_auth(client, "imgother@example.com")

        upload = await client.post(
            "/api/v1/documents/upload",
            headers=owner_headers,
            files={"file": ("diagram.pdf", pdf_bytes, "application/pdf")},
        )
        assert upload.status_code == 201
        doc_id = upload.json()["id"]

        questions = (await client.get(f"/api/v1/documents/{doc_id}/questions", headers=owner_headers)).json()["items"]
        assert len(questions) == 1
        assert len(questions[0]["source_images"]) == 1
        asset_url = questions[0]["source_images"][0]["url"]

        # Owner can fetch image PNG; other user gets 404
        asset_resp = await client.get(asset_url, headers=owner_headers)
        assert asset_resp.status_code == 200
        assert asset_resp.headers["content-type"] == "image/png"
        assert asset_resp.content.startswith(b"\x89PNG")

        denied_asset = await client.get(asset_url, headers=other_headers)
        assert denied_asset.status_code == 404


@pytest.mark.anyio
async def test_fixture_8_hindi_bilingual_pdf_extraction(client, isolated_storage) -> None:
    if _find_devanagari_font() is None:
        pytest.skip("No Devanagari TTF font installed in this environment for fixture generation.")

    hindi_pdf = _build_text_pdf(
        [
            [
                "सामान्य ज्ञान अभ्यास सेट",
                "१. भारत की राजधानी क्या है?",
                "(क) मुंबई  (ख) नई दिल्ली  (ग) कोलकाता  (घ) चेन्नई",
                "२. भारतीय संविधान के जनक किसे कहा जाता है?",
                "(क) महात्मा गांधी  (ख) डॉ. भीमराव आंबेडकर  (ग) जवाहरलाल नेहरू  (घ) सरदार पटेल",
                "उत्तर कुंजी",
                "१. ख",
                "२. ख",
            ]
        ],
        use_devanagari_font=True,
    )

    async with client:
        headers = await _register_and_auth(client, "hindi@example.com")
        upload = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("hindi_paper.pdf", hindi_pdf, "application/pdf")},
        )
        assert upload.status_code == 201
        doc_id = upload.json()["id"]
        items = (await client.get(f"/api/v1/documents/{doc_id}/questions", headers=headers)).json()["items"]
        assert len(items) == 2
        assert items[0]["language"] == "hi"
        assert "भारत की राजधानी" in (items[0]["question_hi"] or "")
        assert items[0]["options"][1]["option_label"] == "ख"
        assert items[0]["candidate_option_number"] == 1
        assert items[1]["candidate_option_number"] == 1


@pytest.mark.anyio
async def test_fixture_10_invalid_corrupted_pdf_and_worker_lifecycle(
    client, engine, isolated_storage, monkeypatch
) -> None:
    async with client:
        headers = await _register_and_auth(client, "worker@example.com")

        # Empty file -> 422
        empty_resp = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("empty.pdf", b"", "application/pdf")},
        )
        assert empty_resp.status_code == 422

        # Spoofed non-PDF -> 422
        spoof_resp = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("fake.pdf", b"<html>not a pdf</html>", "application/pdf")},
        )
        assert spoof_resp.status_code == 422

        # Corrupted %PDF- bytes -> 422
        corrupt_resp = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("broken.pdf", b"%PDF-1.4\ncorrupted-garbage-bytes", "application/pdf")},
        )
        assert corrupt_resp.status_code == 422

        # Worker mode: queued -> duplicate prevention -> worker runs -> retry
        monkeypatch.setenv("PROCESSING_MODE", "worker")
        get_settings.cache_clear()

        valid_pdf = _build_text_pdf(
            [["1. Capital of France?", "(A) Berlin", "(B) Paris", "(C) Rome", "(D) Madrid", "Answer Key", "1. B"]]
        )
        queued_resp = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("queued.pdf", valid_pdf, "application/pdf")},
        )
        assert queued_resp.status_code == 201
        doc_id = queued_resp.json()["id"]
        assert queued_resp.json()["latest_job"]["status"] == "queued"

        # Duplicate retry while queued -> 409
        dup_retry = await client.post(f"/api/v1/documents/{doc_id}/retry-processing", headers=headers)
        assert dup_retry.status_code == 409

        # Interrupted job recovery test
        with Session(engine) as session:
            job = session.scalar(select(ProcessingJob).where(ProcessingJob.paper_id == uuid_from_str(doc_id)))
            job.status = "processing"
            session.commit()
        recovered = recover_interrupted_jobs(engine)
        assert recovered == 1

        # Worker processes queued job
        processed_count = process_pending_jobs(engine)
        assert processed_count == 1

        after = await client.get(f"/api/v1/documents/{doc_id}", headers=headers)
        assert after.status_code == 200
        assert after.json()["questions_count"] == 1
        assert after.json()["latest_job"]["retry_count"] == 1


def uuid_from_str(value: str):
    import uuid
    return uuid.UUID(value)


@pytest.mark.anyio
async def test_format_c_tabular_answer_key_bulk_update_and_security_limits(
    client, isolated_storage, monkeypatch
) -> None:
    pdf_tabular = _build_text_pdf(
        [
            [
                "1. Which gas is most abundant in Earth's atmosphere?",
                "(A) Oxygen  (B) Nitrogen  (C) Carbon dioxide  (D) Argon",
                "2. SI unit of force?",
                "(A) Joule  (B) Pascal  (C) Newton  (D) Watt",
                "Answer Key",
                "Q.No | Ans",
                "1 | B | 2 | C",
            ]
        ]
    )

    async with client:
        headers = await _register_and_auth(client, "tabular@example.com")

        # Size limit enforcement
        monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "1")
        get_settings.cache_clear()
        oversized = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("big.pdf", b"%PDF-1.4\n" + (b"0" * (1024 * 1024 + 64)), "application/pdf")},
        )
        assert oversized.status_code == 422

        monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "25")
        get_settings.cache_clear()

        upload = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("tabular.pdf", pdf_tabular, "application/pdf")},
        )
        assert upload.status_code == 201
        doc_id = upload.json()["id"]

        items = (await client.get(f"/api/v1/documents/{doc_id}/questions", headers=headers)).json()["items"]
        assert len(items) == 2
        assert items[0]["candidate_option_number"] == 1
        assert items[1]["candidate_option_number"] == 2

        # Bulk PATCH /answer-key
        bulk = await client.patch(
            f"/api/v1/documents/{doc_id}/answer-key",
            headers=headers,
            json={
                "entries": [
                    {"question_number": 1, "option_label": "B", "answer_status": "verified"},
                    {"question_number": 2, "answer_status": "no_key"},
                ]
            },
        )
        assert bulk.status_code == 200
        assert bulk.json()["updated"] == 2

        after = (await client.get(f"/api/v1/documents/{doc_id}/questions", headers=headers)).json()["items"]
        assert after[0]["answer_status"] == "verified"
        assert after[0]["verified_option_number"] == 1
        assert after[1]["answer_status"] == "no_key"
        assert after[1]["verified_option_number"] is None

        # Path traversal attempt in asset endpoint rejected safely
        trav = await client.get(f"/api/v1/documents/{doc_id}/assets/..%2Fsource", headers=headers)
        assert trav.status_code == 404

