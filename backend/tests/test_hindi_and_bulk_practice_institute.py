import io
import shutil
import uuid
from pathlib import Path

import pymupdf
import pytest
from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import select
from sqlalchemy.orm import Session

from prepdesk.core.config import get_settings
from prepdesk.core.security import hash_password
from prepdesk.documents.answer_key_parser import AnswerKeyParser
from prepdesk.documents.answer_matcher import AnswerMatcher
from prepdesk.documents.pdf_extractor import detect_legacy_hindi_encoding, extract_pdf_pages
from prepdesk.documents.question_parser import QuestionExtractionEngine
from prepdesk.documents.structure_analyzer import DocumentStructureAnalyzer
from prepdesk.models.content import Question, QuestionOption, QuestionPaper
from prepdesk.models.identity import Profile, Role, RoleAssignment, User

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


def _build_unicode_pdf(pages_lines: list[list[str]], *, devanagari: bool = False) -> bytes:
    doc = pymupdf.open()
    fontfile = _find_devanagari_font() if devanagari else None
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


def _build_rendered_hindi_pdf(
    visual_lines: list[str],
    *,
    hidden_legacy_lines: list[str] | None = None,
) -> bytes:
    """Render clean Devanagari pixels into an image PDF, optionally overlaying broken KrutiDev ASCII text layer."""
    fontfile = _find_devanagari_font()
    assert fontfile is not None
    img = Image.new("RGB", (1400, 1800), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    pil_font = ImageFont.truetype(fontfile, 30)
    y_px = 90
    for line in visual_lines:
        draw.text((80, y_px), line, font=pil_font, fill=(0, 0, 0))
        y_px += 56
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_image(pymupdf.Rect(20, 20, 575, 822), stream=buf.getvalue())
    if hidden_legacy_lines:
        # Simulate broken legacy ASCII text layer (render_mode=3 = invisible glyphs over visible pixels)
        y = 60.0
        for line in hidden_legacy_lines:
            page.insert_text((48.0, y), line, fontsize=11, render_mode=3)
            y += 22.0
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


async def _register_and_auth(client, email: str, name: str = "User") -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"full_name": name, "email": email, "password": PASSWORD},
    )
    assert resp.status_code == 201
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_hindi_legacy_font_and_signature_detection() -> None:
    clean_unicode = "1. भारत की राजधानी क्या है?\n(क) मुंबई (ख) नई दिल्ली"
    clean_diag = detect_legacy_hindi_encoding(clean_unicode, ["Lohit-Devanagari", "Arial"])
    assert clean_diag["is_legacy_hindi_suspected"] is False
    assert clean_diag["devanagari_chars"] > 15

    legacy_kruti = (
        "1. ÒM~e&lSre u`R; fdl tutkfr dk gS\\\n"
        "Bhadma-Saitam dance belongs to which tribe?\n"
        "(a) cSxk dk / Of Baigaon\n"
        "(c) Òkfj;k dk / Of Bharia\n"
        "mÙkj (c) & Òkfj;k tutkfr ds Yk¨x¨a d¨ ÒM+e&lSre u`R; fÁ; gSA"
    )
    legacy_diag = detect_legacy_hindi_encoding(legacy_kruti, ["Bell MT+FPEF", "Kruti Dev 050+FPEF"])
    assert legacy_diag["is_legacy_hindi_suspected"] is True
    assert "Kruti Dev 050+FPEF" in legacy_diag["legacy_font_hits"]
    assert legacy_diag["legacy_signature_hits"] >= 3

    # Even if font name is stripped/anonymized to TT0, suspicious text pattern triggers detection
    anon_diag = detect_legacy_hindi_encoding(legacy_kruti, ["TT0+Subset"])
    assert anon_diag["is_legacy_hindi_suspected"] is True


def test_hindi_all_six_fixtures_and_inline_answer_keys(tmp_path, isolated_storage) -> None:
    if _find_devanagari_font() is None or not shutil.which("tesseract"):
        pytest.skip("Devanagari font and Tesseract hin+eng required for full Hindi PDF fixture suite.")

    # Fixture 1: Clean Unicode Hindi skips OCR cleanly
    f1_path = tmp_path / "unicode_hindi.pdf"
    f1_path.write_bytes(
        _build_unicode_pdf(
            [
                [
                    "सामान्य ज्ञान प्रश्नोत्तरी",
                    "1. भारत की राष्ट्रीय नदी कौन सी है?",
                    "(क) यमुना  (ख) गंगा  (ग) गोदावरी  (घ) कावेरी",
                    "उत्तर कुंजी",
                    "1. ख",
                ]
            ],
            devanagari=True,
        )
    )
    p1 = extract_pdf_pages(f1_path, get_settings())
    assert p1[0].ocr_used is False
    assert p1[0].extraction_method == "text_layer"

    # Fixture 2: Legacy ASCII-corrupted Hindi text layer forces OCR and recovers readable Devanagari + inline key
    legacy_hidden = [
        "1. ÒM~e&lSre u`R; fdl tutkfr dk gS\\",
        "Bhadma-Saitam dance belongs to which tribe?",
        "(a) cSxk dk / Of Baigaon",
        "(b) vcq>ekfM;k dk / Of Abujhmaris",
        "(c) Òkfj;k dk / Of Bharia",
        "(d) lÒh dk / Of all",
        "mÙkj (c) & Òkfj;k tutkfr ds Yk¨x¨a d¨ ;g u`R; fÁ; gSA",
    ]
    visual_hindi = [
        "1. भड़म-सैतम नृत्य किस जनजाति का है?",
        "Bhadma-Saitam dance belongs to which tribe?",
        "(a) बैगा का / Of Baigaon",
        "(b) अबुझमाड़िया का / Of Abujhmaris",
        "(c) भारिया का / Of Bharia",
        "(d) सभी का / Of all",
        "उत्तर (c) — भारिया जनजाति के लोगों को यह नृत्य प्रिय है।",
    ]
    f2_path = tmp_path / "legacy_kruti.pdf"
    f2_path.write_bytes(_build_rendered_hindi_pdf(visual_hindi, hidden_legacy_lines=legacy_hidden))
    p2 = extract_pdf_pages(f2_path, get_settings())
    assert p2[0].ocr_used is True
    assert "legacy" in p2[0].extraction_method
    assert "ÒM~e" in p2[0].raw_text  # original text preserved separately
    assert len(p2[0].ocr_text) > 20
    assert "भारिया" in p2[0].text or "जनजाति" in p2[0].text

    # Fixture 3: Pure Scanned Hindi question paper triggers OCR
    f3_path = tmp_path / "scanned_hindi.pdf"
    f3_path.write_bytes(_build_rendered_hindi_pdf(visual_hindi))
    p3 = extract_pdf_pages(f3_path, get_settings())
    assert p3[0].ocr_used is True
    assert p3[0].extraction_method == "ocr_scanned"
    struct3 = DocumentStructureAnalyzer().analyze(p3)
    qs3 = QuestionExtractionEngine().extract(p3, struct3)
    assert len(qs3) == 1
    assert qs3[0].inline_answer_index == 2  # (c)

    # Fixtures 4, 5, 6: Mixed Hindi-English, Hindi options (क)(ख)(ग)(घ), and Devanagari numerals/keys
    f456_path = tmp_path / "mixed_devanagari_keys.pdf"
    f456_path.write_bytes(
        _build_unicode_pdf(
            [
                [
                    "१. मध्य प्रदेश की राजधानी कौन सी है? / Which is the capital of MP?",
                    "(क) इंदौर / Indore  (ख) भोपाल / Bhopal  (ग) जबलपुर / Jabalpur  (घ) ग्वालियर / Gwalior",
                    "२. सही उत्तर चुनें:",
                    "उत्तर , (ख) — भोपाल मध्य प्रदेश की राजधानी है।",
                    "उत्तर कुंजी",
                    "१. ख",
                ]
            ],
            devanagari=True,
        )
    )
    p456 = extract_pdf_pages(f456_path, get_settings())
    struct456 = DocumentStructureAnalyzer().analyze(p456)
    qs456 = QuestionExtractionEngine().extract(p456, struct456)
    entries456 = AnswerKeyParser().extract(p456, struct456)
    matches456, _ = AnswerMatcher().match_all(qs456, entries456)
    assert len(qs456) == 2
    assert qs456[0].source_question_number == 1
    assert [opt.option_label for opt in qs456[0].options] == ["क", "ख", "ग", "घ"]
    assert matches456[0].candidate_option_number == 1
    assert matches456[0].answer_source == "pdf_answer_key"
    assert qs456[1].inline_answer_label == "ख"
    assert matches456[1].candidate_option_number == 1


@pytest.mark.anyio
async def test_inline_answer_key_persistence_and_bulk_verify_safety_rules(client, engine, isolated_storage) -> None:
    pdf_bytes = _build_unicode_pdf(
        [
            [
                "Mock Bilingual Review Test",
                "1. Capital of India?",
                "(A) Mumbai  (B) New Delhi  (C) Kolkata  (D) Chennai",
                "Answer (B) — New Delhi is the capital of India.",
                "2. Question without any options extracted cleanly",
                "3. Missing question key item?",
                "(A) Alpha  (B) Beta  (C) Gamma  (D) Delta",
            ]
        ]
    )

    async with client:
        headers = await _register_and_auth(client, "bulk@example.com", "Bulk User")
        up = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("inline_test.pdf", pdf_bytes, "application/pdf")},
        )
        assert up.status_code == 201
        doc_id = up.json()["id"]

        # Reload document and check Answer-Key Review metadata persisted in DB
        detail = await client.get(f"/api/v1/documents/{doc_id}", headers=headers)
        assert detail.status_code == 200
        key_entries = detail.json()["metadata"].get("answer_key_entries", [])
        assert len(key_entries) >= 1
        assert key_entries[0]["question_number"] == 1
        assert key_entries[0]["option_index"] == 1
        assert key_entries[0]["source_kind"] == "inline_answer"
        assert "raw_line" in key_entries[0]

        q_list = (await client.get(f"/api/v1/documents/{doc_id}/questions", headers=headers)).json()["items"]
        assert len(q_list) == 3

        # Inject explicit ambiguous, invalid-label, and suspicious Hindi OCR warnings on Q4/Q5/Q6 in DB
        with Session(engine) as session:
            paper_uuid = uuid.UUID(doc_id)
            q_missing_text = Question(
                paper_id=paper_uuid,
                order_index=3,
                source_question_number=4,
                page_start=1,
                page_end=1,
                question_hi=None,
                question_en=None,
                language="en",
                verification_status="needs_review",
                answer_status="unverified",
                candidate_option_number=0,
                answer_source="pdf_answer_key",
                warnings_json=["missing_question_text"],
                options=[QuestionOption(option_number=0, option_label="A", text_en="A"), QuestionOption(option_number=1, option_label="B", text_en="B")],
            )
            q_ambiguous = Question(
                paper_id=paper_uuid,
                order_index=4,
                source_question_number=5,
                page_start=1,
                page_end=1,
                question_en="Ambiguous question?",
                language="en",
                verification_status="needs_review",
                answer_status="unverified",
                candidate_option_number=None,
                answer_source="ambiguous",
                warnings_json=["ambiguous_answer_match"],
                options=[
                    QuestionOption(option_number=0, option_label="A", text_en="1"),
                    QuestionOption(option_number=1, option_label="B", text_en="2"),
                    QuestionOption(option_number=2, option_label="C", text_en="3"),
                    QuestionOption(option_number=3, option_label="D", text_en="4"),
                ],
            )
            q_suspicious_hindi = Question(
                paper_id=paper_uuid,
                order_index=5,
                source_question_number=6,
                page_start=1,
                page_end=1,
                question_hi="ÒM~e&lSre u`R; fdl tutkfr dk gS",
                language="hi",
                verification_status="needs_review",
                answer_status="unverified",
                candidate_option_number=1,
                answer_source="inline_answer",
                ocr_used=True,
                warnings_json=["suspicious_hindi_ocr", "ocr_low_confidence"],
                options=[
                    QuestionOption(option_number=0, option_label="A", text_en="X"),
                    QuestionOption(option_number=1, option_label="B", text_en="Y"),
                    QuestionOption(option_number=2, option_label="C", text_en="Z"),
                    QuestionOption(option_number=3, option_label="D", text_en="W"),
                ],
            )
            q_invalid_lbl = Question(
                paper_id=paper_uuid,
                order_index=6,
                source_question_number=7,
                page_start=1,
                page_end=1,
                question_en="Invalid key question?",
                language="en",
                verification_status="needs_review",
                answer_status="unverified",
                candidate_option_number=None,
                candidate_answer_label="Z",
                answer_source="pdf_answer_key",
                warnings_json=["invalid_answer_label"],
                options=[
                    QuestionOption(option_number=0, option_label="A", text_en="1"),
                    QuestionOption(option_number=1, option_label="B", text_en="2"),
                    QuestionOption(option_number=2, option_label="C", text_en="3"),
                    QuestionOption(option_number=3, option_label="D", text_en="4"),
                ],
            )
            session.add_all([q_missing_text, q_ambiguous, q_suspicious_hindi, q_invalid_lbl])
            session.commit()

        # Run bulk-verify across ALL 7 questions
        bulk = await client.post(
            f"/api/v1/documents/{doc_id}/questions/bulk-verify",
            headers=headers,
            json={"action": "verify_matched"},
        )
        assert bulk.status_code == 200
        bres = bulk.json()
        # ONLY Q1 should be approved; Q2..Q7 MUST be skipped safely with clear reasons!
        assert bres["verified_count"] == 1
        assert bres["skipped_count"] == 6
        skipped_by_num = {item["source_question_number"]: item["reasons"] for item in bres["skipped_items"]}
        assert "missing_options" in skipped_by_num[2]
        assert "missing_answer_key" in skipped_by_num[3]
        assert "missing_question_text" in skipped_by_num[4]
        assert "ambiguous_answer_match" in skipped_by_num[5]
        assert "suspicious_hindi_ocr" in skipped_by_num[6]
        assert "invalid_answer_label" in skipped_by_num[7]

        # Q3 (clean missing key) CAN be bulk-marked 'no_key', while Q6 (suspicious Hindi OCR) still gets skipped!
        q3_id = q_list[2]["id"]
        q6_id = bres["skipped_items"][3]["question_id"]
        # Match Q6 explicitly via source_question_number=6
        q6_item = next(item for item in bres["skipped_items"] if item["source_question_number"] == 6)
        bulk_nokey = await client.post(
            f"/api/v1/documents/{doc_id}/questions/bulk-verify",
            headers=headers,
            json={"action": "mark_no_key", "question_ids": [q3_id, q6_item["question_id"]]},
        )
        assert bulk_nokey.status_code == 200
        assert bulk_nokey.json()["verified_count"] == 1
        assert bulk_nokey.json()["skipped_count"] == 1
        assert q6_item["question_id"] == q6_id or bulk_nokey.json()["skipped_items"][0]["source_question_number"] == 6


@pytest.mark.anyio
async def test_practice_slicing_500_questions_and_evaluation(client, engine, isolated_storage) -> None:
    async with client:
        headers = await _register_and_auth(client, "practice500@example.com", "Practice Student")

        # Seed a 500-question published paper for this user
        with Session(engine) as session:
            user = session.scalar(select(User).where(User.email == "practice500@example.com"))
            paper = QuestionPaper(
                owner_user_id=user.id,
                uploaded_by_user_id=user.id,
                title="MPGK 500 Question Compendium",
                original_filename="mpgk500.pdf",
                storage_key=f"documents/{uuid.uuid4()}/source.pdf",
                sha256="a" * 64,
                page_count=80,
                status="published",
                marking_scheme_json={"correct_marks": 2.0, "wrong_penalty": 0.5},
            )
            session.add(paper)
            session.flush()
            for idx in range(500):
                has_key = idx < 495
                q = Question(
                    paper_id=paper.id,
                    order_index=idx,
                    source_question_number=idx + 1,
                    page_start=(idx // 7) + 1,
                    page_end=(idx // 7) + 1,
                    question_en=f"Sample question {idx + 1}?",
                    language="en",
                    verification_status="published",
                    answer_status="verified" if has_key else "no_key",
                    verified_option_number=(idx % 4) if has_key else None,
                    candidate_option_number=(idx % 4) if has_key else None,
                    answer_source="inline_answer" if has_key else "missing",
                    options=[
                        QuestionOption(option_number=opt_idx, option_label=chr(65 + opt_idx), text_en=f"Opt {opt_idx}")
                        for opt_idx in range(4)
                    ],
                )
                session.add(q)
            session.commit()
            paper_id = str(paper.id)

        # Eligibility shows 500 total & available
        elig = await client.get(f"/api/v1/practice/papers/{paper_id}/eligibility", headers=headers)
        assert elig.status_code == 200
        assert elig.json()["total_paper_questions"] == 500
        assert elig.json()["available_questions"] == 500
        assert elig.json()["has_attempt_history"] is False

        # Reject invalid count > available or < 1
        bad = await client.post(
            f"/api/v1/practice/papers/{paper_id}/sessions",
            headers=headers,
            json={"question_count": 501, "selection_mode": "original"},
        )
        assert bad.status_code == 422

        # Create 100-question original-order practice session
        sess = await client.post(
            f"/api/v1/practice/papers/{paper_id}/sessions",
            headers=headers,
            json={"question_count": 100, "selection_mode": "original"},
        )
        assert sess.status_code == 201
        sdata = sess.json()
        assert sdata["selected_count"] == 100
        assert sdata["total_paper_questions"] == 500
        assert len(sdata["questions"]) == 100
        assert sdata["questions"][0]["source_question_number"] == 1
        assert sdata["questions"][99]["source_question_number"] == 100
        session_id = sdata["session_id"]

        # Confirm source QuestionPaper still has 500 questions!
        paper_check = await client.get(f"/api/v1/documents/{paper_id}", headers=headers)
        assert paper_check.json()["questions_count"] == 500

        # Answer Q1 correctly (opt 0), Q2 correctly (opt 1), Q3 wrongly (opt 0 vs correct 2)
        q1_id = sdata["questions"][0]["question_id"]
        q2_id = sdata["questions"][1]["question_id"]
        q3_id = sdata["questions"][2]["question_id"]
        a1 = await client.put(
            f"/api/v1/practice/sessions/{session_id}/answers/{q1_id}",
            headers=headers,
            json={"selected_option_number": 0},
        )
        assert a1.status_code == 200 and a1.json()["is_correct"] is True
        a2 = await client.put(
            f"/api/v1/practice/sessions/{session_id}/answers/{q2_id}",
            headers=headers,
            json={"selected_option_number": 1},
        )
        assert a2.status_code == 200 and a2.json()["is_correct"] is True
        a3 = await client.put(
            f"/api/v1/practice/sessions/{session_id}/answers/{q3_id}",
            headers=headers,
            json={"selected_option_number": 0},
        )
        assert a3.status_code == 200 and a3.json()["is_correct"] is False

        # Submit session and check score (2 * 2.0 - 1 * 0.5 = 3.5)
        submitted = await client.post(f"/api/v1/practice/sessions/{session_id}/submit", headers=headers)
        assert submitted.status_code == 200
        sub_json = submitted.json()
        assert sub_json["correct_count"] == 2
        assert sub_json["wrong_count"] == 1
        assert sub_json["skipped_count"] == 97
        assert sub_json["score"] == 3.5

        # Random 50 selection also succeeds with 50 unique questions
        rand_sess = await client.post(
            f"/api/v1/practice/papers/{paper_id}/sessions",
            headers=headers,
            json={"question_count": 50, "selection_mode": "random"},
        )
        assert rand_sess.status_code == 201
        assert len(set(rand_sess.json()["selected_question_ids"])) == 50

        # History now allows 'incorrect' filter (count = 1)
        elig2 = await client.get(f"/api/v1/practice/papers/{paper_id}/eligibility", headers=headers)
        assert elig2.json()["has_attempt_history"] is True
        assert elig2.json()["incorrect_count"] == 1
        inc_sess = await client.post(
            f"/api/v1/practice/papers/{paper_id}/sessions",
            headers=headers,
            json={"question_count": 1, "selection_mode": "incorrect"},
        )
        assert inc_sess.status_code == 201
        assert inc_sess.json()["questions"][0]["question_id"] == q3_id


@pytest.mark.anyio
async def test_student_vs_institute_separation_and_cross_tenant_isolation(client, engine, isolated_storage) -> None:
    pdf_bytes = _build_unicode_pdf(
        [
            [
                "Institute Mock Set 1",
                "1. Unit of electrical resistance?",
                "(A) Volt  (B) Ampere  (C) Ohm  (D) Watt",
                "Answer Key",
                "1. C",
            ]
        ]
    )

    async with client:
        student_headers = await _register_and_auth(client, "stud@example.com", "Pure Student")
        teacher_a_headers = await _register_and_auth(client, "teacha@example.com", "Teacher A")
        teacher_b_headers = await _register_and_auth(client, "teachb@example.com", "Teacher B")

        # Create Super Admin & assign Institutions + Teacher roles via admin API
        with Session(engine) as session:
            admin_user = User(email="superadmin_inst@example.com", password_hash=hash_password(PASSWORD), is_active=True)
            session.add(admin_user)
            session.flush()
            session.add(Profile(user_id=admin_user.id, display_name="Admin", preferred_language="en"))
            sa_role = session.scalar(select(Role).where(Role.code == "SUPER_ADMIN"))
            if sa_role is None:
                sa_role = Role(code="SUPER_ADMIN", name="Super Admin", scope="platform")
                session.add(sa_role)
                session.flush()
            session.add(RoleAssignment(user_id=admin_user.id, role_id=sa_role.id, scope="platform", is_active=True))
            session.commit()

        admin_login = await client.post(
            "/api/v1/auth/login",
            json={"email": "superadmin_inst@example.com", "password": PASSWORD},
        )
        admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

        inst_a = (
            await client.post(
                "/api/v1/admin/institutions",
                headers=admin_headers,
                json={"name": "Alpha Coaching", "slug": "alpha-coaching"},
            )
        ).json()
        inst_b = (
            await client.post(
                "/api/v1/admin/institutions",
                headers=admin_headers,
                json={"name": "Beta Academy", "slug": "beta-academy"},
            )
        ).json()

        with Session(engine) as session:
            ta_id = str(session.scalar(select(User.id).where(User.email == "teacha@example.com")))
            tb_id = str(session.scalar(select(User.id).where(User.email == "teachb@example.com")))

        r_ta = await client.post(
            f"/api/v1/admin/users/{ta_id}/institution-role",
            headers=admin_headers,
            json={"institution_id": inst_a["id"], "role": "TEACHER"},
        )
        assert r_ta.status_code == 200, r_ta.text
        r_tb = await client.post(
            f"/api/v1/admin/users/{tb_id}/institution-role",
            headers=admin_headers,
            json={"institution_id": inst_b["id"], "role": "TEACHER"},
        )
        assert r_tb.status_code == 200, r_tb.text

        # Student MUST receive 403 on institute endpoints
        denied_ctx = await client.get("/api/v1/institute/context", headers=student_headers)
        assert denied_ctx.status_code == 403
        denied_up = await client.post(
            "/api/v1/institute/documents/upload",
            headers=student_headers,
            files={"file": ("hack.pdf", pdf_bytes, "application/pdf")},
        )
        assert denied_up.status_code == 403

        # Teacher A uploads to Alpha Coaching
        up_a = await client.post(
            "/api/v1/institute/documents/upload",
            headers=teacher_a_headers,
            files={"file": ("inst_a.pdf", pdf_bytes, "application/pdf")},
        )
        assert up_a.status_code == 201
        inst_doc_id = up_a.json()["id"]

        # Institute paper MUST NOT leak into student /documents list or /documents/{id}
        stud_list = (await client.get("/api/v1/documents", headers=student_headers)).json()["items"]
        assert inst_doc_id not in [item["id"] for item in stud_list]
        assert (await client.get(f"/api/v1/documents/{inst_doc_id}", headers=student_headers)).status_code == 404
        assert (await client.get(f"/api/v1/practice/papers/{inst_doc_id}/eligibility", headers=student_headers)).status_code == 404

        # Teacher A's own personal /documents list ALSO stays isolated from institute documents
        ta_personal_list = (await client.get("/api/v1/documents", headers=teacher_a_headers)).json()["items"]
        assert inst_doc_id not in [item["id"] for item in ta_personal_list]

        # Teacher B (Beta Academy) MUST NOT see or modify Alpha Coaching paper
        assert (await client.get(f"/api/v1/institute/documents/{inst_doc_id}", headers=teacher_b_headers)).status_code == 404
        tb_list = (await client.get("/api/v1/institute/documents", headers=teacher_b_headers)).json()["items"]
        assert inst_doc_id not in [item["id"] for item in tb_list]

        # Teacher A bulk-verifies, completes review, and builds an institute exam
        bv = await client.post(
            f"/api/v1/institute/documents/{inst_doc_id}/questions/bulk-verify",
            headers=teacher_a_headers,
            json={"action": "verify_matched"},
        )
        assert bv.status_code == 200 and bv.json()["verified_count"] == 1
        comp = await client.post(
            f"/api/v1/institute/documents/{inst_doc_id}/review/complete",
            headers=teacher_a_headers,
            json={"accept_matched_candidates": True},
        )
        assert comp.status_code == 200 and comp.json()["status"] == "published"
        exam = await client.post(
            "/api/v1/institute/exams",
            headers=teacher_a_headers,
            json={"question_paper_id": inst_doc_id, "title": "Alpha Weekly Physics Test", "duration_minutes": 30},
        )
        assert exam.status_code == 201 and exam.json()["questions_count"] == 1


@pytest.mark.anyio
async def test_hindi_ocr_parser_fixes_draft_practice_exam_and_lan_cors(client, engine, isolated_storage) -> None:
    from prepdesk.documents.pdf_extractor import analyze_hindi_text_quality
    from prepdesk.documents.types import DocumentStructure, ExtractedPage

    # 1. Ordinary English semicolons must NOT trigger legacy KrutiDev collisions
    semicolon_q = analyze_hindi_text_quality(
        "424. In which year; Sanjay Gandhi project started? In which inscription; Gond dynasty?",
        [],
    )
    assert semicolon_q["legacy_signature_hits"] == 0

    # 2. Glued (b), OCR (४)/(७)/(०)/(१), and math/year lines do NOT corrupt MCQ extraction
    ocr_page = ExtractedPage(
        page_number=1,
        width=595,
        height=842,
        raw_text="",
        text=(
            "1. राज्य का सबसे बड़ा औद्योगिक केन्द्र है-\n"
            "(a) पीथमपुर / Pithampur(b) देवास\n"
            "(०) खण्डवा (१) धार\n"
            "2.\n5% हल\n"
            "2018. में प्रमुख परियोजना प्रारंभ हुई।\n"
            "2. ठाकुर रणमत सिंह ने संघर्ष कहाँ किया?\n"
            "(४) सागर / Sagar  (७) रीवा / Rewa  (०) पन्ना / Panna  (१) सीधी / Sidhi\n"
            "उत्तर (७) — रीवा।"
        ),
        ocr_used=True,
        extraction_method="ocr_legacy_hindi_span_override",
    )
    qs = QuestionExtractionEngine().extract([ocr_page], DocumentStructure())
    assert len(qs) == 2
    assert len(qs[0].options) == 4
    assert qs[0].options[1].text.startswith("देवास")
    assert len(qs[1].options) == 4
    assert qs[1].inline_answer_index == 1  # (७) -> b

    # 3. Newly uploaded needs_review paper with 0 verified questions MUST expose Practice, Exam & PDF file access
    pdf_bytes = _build_unicode_pdf(
        [
            [
                "Draft Practice & Exam Paper",
                "1. Capital of Madhya Pradesh?",
                "(A) Indore  (B) Bhopal  (C) Jabalpur  (D) Gwalior",
                "2. Narmada originates from?",
                "(A) Amarkantak  (B) Pachmarhi  (C) Ujjain  (D) Betul",
            ]
        ]
    )
    async with client:
        # Verify LAN IP CORS origin succeeds
        preflight = await client.options(
            "/api/v1/documents",
            headers={
                "Origin": "http://192.168.1.45:5173",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == "http://192.168.1.45:5173"

        headers = await _register_and_auth(client, "draft_ready@example.com", "Draft Student")
        up = await client.post(
            "/api/v1/documents/upload",
            headers=headers,
            files={"file": ("draft_ready.pdf", pdf_bytes, "application/pdf")},
        )
        assert up.status_code == 201
        doc_id = up.json()["id"]
        detail = await client.get(f"/api/v1/documents/{doc_id}", headers=headers)
        assert detail.status_code == 200
        assert detail.json()["status"] == "needs_review"

        # Original PDF file endpoint serves valid PDF
        pdf_resp = await client.get(f"/api/v1/documents/{doc_id}/file", headers=headers)
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"] == "application/pdf"
        assert pdf_resp.content.startswith(b"%PDF")

        # Practice eligibility and session launch work immediately without manual verification click-through
        elig = await client.get(f"/api/v1/practice/papers/{doc_id}/eligibility", headers=headers)
        assert elig.status_code == 200
        assert elig.json()["is_eligible"] is True
        assert elig.json()["available_questions"] == 2

        prac = await client.post(
            f"/api/v1/practice/papers/{doc_id}/sessions",
            headers=headers,
            json={"question_count": 2, "selection_mode": "original"},
        )
        assert prac.status_code == 201
        assert prac.json()["selected_count"] == 2

        # Exam Mode /available lists this paper immediately too
        avail = await client.get("/api/v1/exams/available", headers=headers)
        assert avail.status_code == 200
        paper_ids = [p["paper_id"] for p in avail.json()["papers"]]
        assert doc_id in paper_ids
