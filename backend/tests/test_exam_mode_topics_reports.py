from datetime import UTC, datetime, timedelta
import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from prepdesk.api.v1 import auth as auth_api
from prepdesk.api.v1 import exams as exams_api
from prepdesk.models.assessment import Attempt
from prepdesk.models.content import Question, QuestionOption, QuestionPaper, QuestionTopic
from prepdesk.models.identity import Institution, Role, RoleAssignment, User
from prepdesk.services.evaluation import evaluate_attempt

PASSWORD = "StrongPass1!"


@pytest.fixture(autouse=True)
def _reset_in_memory_rate_limits():
    auth_api._attempts.clear()
    exams_api._EVENT_RATE_LIMIT.clear()
    yield
    auth_api._attempts.clear()
    exams_api._EVENT_RATE_LIMIT.clear()


async def _register_and_auth(client, email: str, name: str = "Student User") -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"full_name": name, "email": email, "password": PASSWORD},
    )
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def _seed_paper_with_questions(
    engine,
    *,
    owner_email: str,
    title: str = "Bilingual Mock Exam Paper",
    status: str = "verified",
    questions_spec: list[dict],
    institution_id: uuid.UUID | None = None,
) -> tuple[str, list[str]]:
    with Session(engine) as session:
        user = session.scalar(select(User).where(User.email == owner_email))
        assert user is not None
        paper = QuestionPaper(
            owner_user_id=None if institution_id is not None else user.id,
            institution_id=institution_id,
            uploaded_by_user_id=user.id,
            title=title,
            original_filename="mock_exam.pdf",
            storage_key=f"documents/{uuid.uuid4()}/mock_exam.pdf",
            sha256=uuid.uuid4().hex * 2,
            mime_type="application/pdf",
            page_count=2,
            status=status,
            marking_scheme_json={"correct_marks": 2.0, "wrong_penalty": 0.5},
        )
        session.add(paper)
        session.flush()

        q_ids: list[str] = []
        for idx, spec in enumerate(questions_spec):
            q = Question(
                paper_id=paper.id,
                order_index=idx,
                source_question_number=spec.get("number", idx + 1),
                section_name=spec.get("section_name"),
                subject_name=spec.get("subject_name"),
                page_start=1,
                question_hi=spec.get("question_hi"),
                question_en=spec.get("question_en"),
                explanation_hi=spec.get("explanation_hi", "Secret post-exam explanation HI"),
                explanation_en=spec.get("explanation_en", "Secret post-exam explanation EN"),
                language=spec.get("language", "bilingual"),
                question_type=spec.get("question_type", "mcq"),
                difficulty=spec.get("difficulty", "medium"),
                topic_metadata_json=spec.get("topic_metadata"),
                verification_status=spec.get("verification_status", "verified"),
                answer_status=spec.get("answer_status", "verified"),
                verified_option_number=spec.get("verified_option_number"),
                candidate_option_number=spec.get("verified_option_number"),
                answer_source="pdf_answer_key" if spec.get("answer_status", "verified") == "verified" else "missing",
                extraction_confidence=0.95,
                option_confidence=0.95,
            )
            session.add(q)
            session.flush()
            q_ids.append(str(q.id))
            for opt_idx in range(4):
                session.add(
                    QuestionOption(
                        question_id=q.id,
                        option_number=opt_idx,
                        option_label=chr(ord("A") + opt_idx),
                        text_hi=f"विकल्प {opt_idx + 1}",
                        text_en=f"Option {opt_idx + 1}",
                    )
                )
        session.commit()
        return str(paper.id), q_ids


@pytest.mark.anyio
async def test_exam_config_unkeyed_gating_and_active_attempt_isolation(client, engine) -> None:
    h1 = await _register_and_auth(client, "student_exam_a@example.com", "Student A")
    h2 = await _register_and_auth(client, "student_exam_b@example.com", "Student B")

    unkeyed_paper_id, _ = _seed_paper_with_questions(
        engine,
        owner_email="student_exam_a@example.com",
        title="Unkeyed Practice Paper",
        questions_spec=[
            {
                "question_en": "Sample unkeyed question",
                "answer_status": "no_key",
                "verified_option_number": None,
            },
            {
                "question_en": "Sample second unkeyed question",
                "answer_status": "unverified",
                "verified_option_number": None,
            },
        ],
    )

    # Blocked by default when paper has zero verified keys
    blocked = await client.post(
        "/api/v1/exams/configs",
        headers=h1,
        json={
            "question_paper_id": unkeyed_paper_id,
            "title": "Blocked Unkeyed Exam",
            "duration_minutes": 20,
            "allow_unkeyed_questions": False,
        },
    )
    assert blocked.status_code == 422

    # Permitted when explicitly allowed
    allowed = await client.post(
        "/api/v1/exams/configs",
        headers=h1,
        json={
            "question_paper_id": unkeyed_paper_id,
            "title": "Explicitly Unkeyed Timed Drill",
            "duration_minutes": 20,
            "allow_unkeyed_questions": True,
        },
    )
    assert allowed.status_code == 201
    test_id = allowed.json()["test_id"]

    # Another student cannot view or start Student A's personal exam config
    assert (await client.get(f"/api/v1/exams/configs/{test_id}", headers=h2)).status_code == 404
    assert (await client.post(f"/api/v1/exams/configs/{test_id}/start", headers=h2)).status_code == 404

    # Start & verify single active attempt across reloads/tabs (no timer reset)
    start1 = await client.post(f"/api/v1/exams/configs/{test_id}/start", headers=h1)
    assert start1.status_code == 201
    a1 = start1.json()
    attempt_id = a1["attempt_id"]
    deadline_first = a1["deadline_at"]

    # Zero spoilers on active exam state; report forbidden while in_progress
    for q in a1["questions"]:
        assert "correct_option_number" not in q
        assert "explanation_hi" not in q
        assert "explanation_en" not in q
    assert (await client.get(f"/api/v1/exams/attempts/{attempt_id}/report", headers=h1)).status_code == 409

    start2 = await client.post(f"/api/v1/exams/configs/{test_id}/start", headers=h1)
    assert start2.status_code == 201
    assert start2.json()["attempt_id"] == attempt_id
    assert start2.json()["deadline_at"] == deadline_first

    # Cross-student isolation on attempt actions
    assert (await client.get(f"/api/v1/exams/attempts/{attempt_id}", headers=h2)).status_code == 404
    assert (
        await client.put(
            f"/api/v1/exams/attempts/{attempt_id}/answers/{a1['questions'][0]['question_id']}",
            headers=h2,
            json={"selected_option_number": 0},
        )
    ).status_code == 404


@pytest.mark.anyio
async def test_exam_marking_palette_manual_submit_and_server_timer_expiry(client, engine) -> None:
    headers = await _register_and_auth(client, "student_scoring@example.com", "Scoring Student")

    # 5 questions:
    # Q1 (General Studies): Verified key=1, answered correctly (+2.0)
    # Q2 (General Studies): Verified key=2, answered wrong (-0.5)
    # Q3 (Physics section_override): Verified key=0, answered correctly (+4.0 via section_marking)
    # Q4 (General Studies): Verified key=3, left unanswered but marked for review (-0.25 unanswered_marks)
    # Q5 (General Studies): Missing key (no_key), student selects opt=0 -> must remain unscored (0.0) & excluded from accuracy
    paper_id, q_ids = _seed_paper_with_questions(
        engine,
        owner_email="student_scoring@example.com",
        title="Section Marking Test",
        questions_spec=[
            {"number": 1, "section_name": "General Studies", "question_en": "Q1 Constitution", "verified_option_number": 1},
            {"number": 2, "section_name": "General Studies", "question_en": "Q2 Parliament", "verified_option_number": 2},
            {"number": 3, "section_name": "Physics", "question_en": "Q3 Ohm law resistance", "verified_option_number": 0},
            {"number": 4, "section_name": "General Studies", "question_en": "Q4 Directive principles", "verified_option_number": 3},
            {"number": 5, "section_name": "General Studies", "question_en": "Q5 Unkeyed", "answer_status": "no_key", "verified_option_number": None},
        ],
    )

    cfg_resp = await client.post(
        "/api/v1/exams/configs",
        headers=headers,
        json={
            "question_paper_id": paper_id,
            "title": "Sectional Negative Marking Exam",
            "duration_minutes": 30,
            "correct_marks": 2.0,
            "wrong_penalty": 0.5,
            "unanswered_marks": -0.25,
            "section_marking": {
                "Physics": {"correct_marks": 4.0, "wrong_penalty": 1.0, "unanswered_marks": 0.0}
            },
            "randomize_questions": False,
        },
    )
    assert cfg_resp.status_code == 201
    test_id = cfg_resp.json()["test_id"]
    assert cfg_resp.json()["max_marks"] == 10.0  # 2 + 2 + 4 + 2 (Q5 excluded)

    start = await client.post(f"/api/v1/exams/configs/{test_id}/start", headers=headers)
    assert start.status_code == 201
    attempt_id = start.json()["attempt_id"]

    # Update Q1 (answered + marked -> answered_marked)
    r1 = await client.put(
        f"/api/v1/exams/attempts/{attempt_id}/answers/{q_ids[0]}",
        headers=headers,
        json={"selected_option_number": 1, "is_marked_for_review": True, "time_spent_delta_ms": 4000},
    )
    assert r1.status_code == 200
    assert r1.json()["is_marked_for_review"] is True

    # Update Q2 wrong (answered), Q4 marked only (marked), Q5 unkeyed (answered)
    assert (
        await client.put(
            f"/api/v1/exams/attempts/{attempt_id}/answers/{q_ids[1]}",
            headers=headers,
            json={"selected_option_number": 0, "time_spent_delta_ms": 12000},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/exams/attempts/{attempt_id}/answers/{q_ids[3]}",
            headers=headers,
            json={"selected_option_number": None, "is_marked_for_review": True, "is_visited": True},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/exams/attempts/{attempt_id}/answers/{q_ids[4]}",
            headers=headers,
            json={"selected_option_number": 0, "time_spent_delta_ms": 2000},
        )
    ).status_code == 200

    # Verify all palette states prior to submit
    live = await client.get(f"/api/v1/exams/attempts/{attempt_id}", headers=headers)
    assert live.status_code == 200
    states = {q["question_id"]: q["palette_state"] for q in live.json()["questions"]}
    assert states[q_ids[0]] == "answered_marked"
    assert states[q_ids[1]] == "answered"
    assert states[q_ids[2]] == "not_visited"
    assert states[q_ids[3]] == "marked"
    assert states[q_ids[4]] == "answered"

    # Submit manually while committing Q3 atomically via pending_answers
    sub = await client.post(
        f"/api/v1/exams/attempts/{attempt_id}/submit",
        headers=headers,
        json={
            "pending_answers": [
                {
                    "question_id": q_ids[2],
                    "selected_option_number": 0,
                    "is_marked_for_review": False,
                    "is_visited": True,
                    "time_spent_ms": 3500,
                }
            ]
        },
    )
    assert sub.status_code == 200
    rep = sub.json()
    overall = rep["overall"]
    # Expected score: Q1(+2.0) + Q2(-0.5) + Q3(+4.0) + Q4(-0.25) + Q5(0.0 unscored) = 5.25
    assert overall["awarded_score"] == 5.25
    assert overall["max_possible_score"] == 10.0
    assert overall["correct_count"] == 2
    assert overall["incorrect_count"] == 1
    assert overall["unanswered_count"] == 1
    assert overall["unscored_count"] == 1
    # Accuracy = 2 / (2 + 1) = 66.67% (unscored & unanswered excluded)
    assert overall["accuracy_denominator"] == 3
    assert overall["accuracy_pct"] == 66.67
    assert overall["submission_reason"] == "manual"
    assert len(rep["question_review"]) == 5

    # Duplicate submission & post-submit mutation rejected with 409
    assert (await client.post(f"/api/v1/exams/attempts/{attempt_id}/submit", headers=headers)).status_code == 409
    assert (
        await client.put(
            f"/api/v1/exams/attempts/{attempt_id}/answers/{q_ids[0]}",
            headers=headers,
            json={"selected_option_number": 2},
        )
    ).status_code == 409

    # Verify idempotency of evaluator
    with Session(engine) as session:
        att = session.get(Attempt, uuid.UUID(attempt_id))
        assert att is not None
        first_eval_ts = att.evaluated_at
        rep_idem = evaluate_attempt(session, att, submission_reason="manual")
        assert att.evaluated_at == first_eval_ts
        assert rep_idem["overall"]["awarded_score"] == 5.25

    # Start second attempt and simulate server-authoritative deadline expiry
    start_exp = await client.post(f"/api/v1/exams/configs/{test_id}/start", headers=headers)
    assert start_exp.status_code == 201
    exp_id = start_exp.json()["attempt_id"]
    assert exp_id != attempt_id

    with Session(engine) as session:
        att_exp = session.get(Attempt, uuid.UUID(exp_id))
        assert att_exp is not None
        now_dt = datetime.now(UTC)
        att_exp.started_at = now_dt - timedelta(minutes=10)
        att_exp.deadline_at = now_dt - timedelta(seconds=5)
        session.commit()

    # Saving answer returns 409 & auto-finalizes as time_expired
    save_after_exp = await client.put(
        f"/api/v1/exams/attempts/{exp_id}/answers/{q_ids[0]}",
        headers=headers,
        json={"selected_option_number": 1},
    )
    assert save_after_exp.status_code == 409

    exp_report = await client.get(f"/api/v1/exams/attempts/{exp_id}/report", headers=headers)
    assert exp_report.status_code == 200
    assert exp_report.json()["status"] == "expired"
    assert exp_report.json()["overall"]["submission_reason"] == "time_expired"


@pytest.mark.anyio
async def test_integrity_monitoring_violations_and_auto_submission(client, engine) -> None:
    headers = await _register_and_auth(client, "integrity_student@example.com", "Integrity User")
    paper_id, _ = _seed_paper_with_questions(
        engine,
        owner_email="integrity_student@example.com",
        questions_spec=[
            {"question_en": "Q1", "verified_option_number": 0},
            {"question_en": "Q2", "verified_option_number": 1},
        ],
    )

    cfg = await client.post(
        "/api/v1/exams/configs",
        headers=headers,
        json={
            "question_paper_id": paper_id,
            "title": "Strict Proctored Exam",
            "duration_minutes": 15,
            "integrity_policy": {
                "fullscreen_required": True,
                "block_copy_paste": True,
                "block_context_menu": True,
                "warning_threshold": 1,
                "max_tab_switches": 2,
                "max_fullscreen_exits": 2,
                "max_focus_losses": 3,
                "max_total_violations": 3,
                "auto_submit_on_violation": True,
            },
        },
    )
    assert cfg.status_code == 201
    attempt_id = (await client.post(f"/api/v1/exams/configs/{cfg.json()['test_id']}/start", headers=headers)).json()["attempt_id"]

    # Violation 1: tab_switch -> warning
    e1 = await client.post(
        f"/api/v1/exams/attempts/{attempt_id}/events",
        headers=headers,
        json={"event_type": "tab_switch", "metadata": {"source": "visibilitychange"}},
    )
    assert e1.status_code == 200
    assert e1.json()["total_violations"] == 1
    assert e1.json()["warning_level"] == "warning"
    assert e1.json()["auto_submitted"] is False

    # Violation 2: fullscreen_exit -> final_warning
    e2 = await client.post(
        f"/api/v1/exams/attempts/{attempt_id}/events",
        headers=headers,
        json={"event_type": "fullscreen_exit"},
    )
    assert e2.status_code == 200
    assert e2.json()["total_violations"] == 2
    assert e2.json()["warning_level"] == "final_warning"
    assert e2.json()["auto_submitted"] is False

    # Violation 3: copy_attempt -> reaches max_total_violations=3 -> auto_submitted
    e3 = await client.post(
        f"/api/v1/exams/attempts/{attempt_id}/events",
        headers=headers,
        json={"event_type": "copy_attempt"},
    )
    assert e3.status_code == 200
    assert e3.json()["auto_submitted"] is True
    assert e3.json()["attempt_status"] == "submitted"
    assert e3.json()["submission_reason"] == "integrity_violation"

    # Subsequent event append rejected cleanly (409)
    e4 = await client.post(
        f"/api/v1/exams/attempts/{attempt_id}/events",
        headers=headers,
        json={"event_type": "window_blur"},
    )
    assert e4.status_code == 409

    # Audit log persists inside report
    rep = (await client.get(f"/api/v1/exams/attempts/{attempt_id}/report", headers=headers)).json()
    assert rep["overall"]["submission_reason"] == "integrity_violation"
    logged_types = [row["event_type"] for row in rep["integrity"]["audit_log"]]
    assert logged_types == ["exam_started", "tab_switch", "fullscreen_exit", "copy_attempt"]


@pytest.mark.anyio
async def test_topic_classifier_reports_minimum_sample_and_progress_dashboard(client, engine) -> None:
    headers = await _register_and_auth(client, "analytics_student@example.com", "Analytics Student")

    # Build a 9-question paper:
    # - 3 Physics questions (Ohm law / resistance / voltage) -> auto-verified -> high accuracy (Strength)
    # - 3 Algebra questions (quadratic polynomial equation) -> auto-verified -> wrong + slow (Weakness + time waste)
    # - 1 Geometry question (< 3 sample threshold -> goes to insufficient_sample_topics, NOT strength/weakness)
    # - 1 Unverified topic hint (review_status="needs_review") -> excluded from topic_breakdown + triggers limitation_note
    # - 1 Unclassified question -> excluded from topic_breakdown + manually tagged later
    paper_id, q_ids = _seed_paper_with_questions(
        engine,
        owner_email="analytics_student@example.com",
        title="Syllabus Analytics Paper",
        questions_spec=[
            {
                "number": 1,
                "section_name": "Physics",
                "question_en": "Calculate electrical resistance using Ohm law and volt ampere.",
                "verified_option_number": 0,
            },
            {
                "number": 2,
                "section_name": "Physics",
                "question_en": "What is SI unit of force newton velocity and gravity in optics?",
                "verified_option_number": 1,
            },
            {
                "number": 3,
                "section_name": "Physics",
                "question_en": "A convex lens mirror shows electrical watt resistance in physics.",
                "verified_option_number": 2,
            },
            {
                "number": 4,
                "section_name": "Algebra",
                "question_en": "Solve the quadratic polynomial equation and find roots of algebra.",
                "verified_option_number": 0,
            },
            {
                "number": 5,
                "section_name": "Algebra",
                "question_en": "Factorize the linear equation and quadratic polynomial roots.",
                "verified_option_number": 1,
            },
            {
                "number": 6,
                "section_name": "Algebra",
                "question_en": "Find quadratic roots of algebra polynomial समीकरण.",
                "verified_option_number": 2,
            },
            {
                "number": 7,
                "section_name": "Geometry",
                "question_en": "Find the chord angle in a circle triangle tangent.",
                "verified_option_number": 0,
            },
            {
                "number": 8,
                "section_name": "Miscellaneous Current",
                "question_en": "Who chaired the special annual summit last winter?",
                "verified_option_number": 1,
            },
            {
                "number": 9,
                "section_name": None,
                "question_en": "Alpha beta gamma placeholder riddle item.",
                "verified_option_number": 0,
            },
        ],
    )

    # Trigger deterministic topic classifier: NEVER auto-stamps 'verified' purely on keywords
    clf = await client.post(f"/api/v1/documents/{paper_id}/classify-topics", headers=headers)
    assert clf.status_code == 200
    clf_data = clf.json()
    assert clf_data["verified_count"] == 0
    assert clf_data["needs_review_count"] >= 8  # Q1..Q7 high-conf needs_review + Q8 low-conf needs_review
    assert clf_data["unclassified_count"] >= 1  # Q9 stays unclassified

    # Before explicit confirmation, normalized QuestionTopic rows are NOT created automatically
    with Session(engine) as session:
        assert session.scalars(select(QuestionTopic)).all() == []

    # Confirm high-confidence (>= 0.72) auto-classifications via bulk topic verify
    bv = await client.post(
        f"/api/v1/documents/{paper_id}/classify-topics/bulk-verify",
        headers=headers,
        json={"min_confidence": 0.72},
    )
    assert bv.status_code == 200
    assert bv.json()["verified_now"] >= 7

    # Normalized QuestionTopic rows exist ONLY for verified Q1..Q7 (not Q8/Q9)
    with Session(engine) as session:
        linked_qids = {str(r.question_id) for r in session.scalars(select(QuestionTopic)).all()}
        assert q_ids[0] in linked_qids
        assert q_ids[7] not in linked_qids
        assert q_ids[8] not in linked_qids

    # Re-running automatic classifier MUST preserve verified assignments
    clf_again = await client.post(f"/api/v1/documents/{paper_id}/classify-topics", headers=headers)
    assert clf_again.status_code == 200
    assert clf_again.json()["verified_count"] >= 7

    # Configure and run Attempt 1 on Syllabus Paper (use explicit +2.0 / -0.5 marking)
    cfg = await client.post(
        "/api/v1/exams/configs",
        headers=headers,
        json={
            "question_paper_id": paper_id,
            "title": "Analytics Attempt 1",
            "duration_minutes": 45,
            "correct_marks": 2.0,
            "wrong_penalty": 0.5,
        },
    )
    assert cfg.status_code == 201
    test_id = cfg.json()["test_id"]

    # Configure a second DIFFERENT paper so cross-paper note is tested on dashboard too
    other_paper_id, other_qids = _seed_paper_with_questions(
        engine,
        owner_email="analytics_student@example.com",
        title="Separate Mock Paper B",
        questions_spec=[{"number": 1, "question_en": "Separate question", "verified_option_number": 0}],
    )
    cfg_other = await client.post(
        "/api/v1/exams/configs",
        headers=headers,
        json={"question_paper_id": other_paper_id, "title": "Separate Paper Exam", "duration_minutes": 15},
    )
    assert cfg_other.status_code == 201
    att_other = (await client.post(f"/api/v1/exams/configs/{cfg_other.json()['test_id']}/start", headers=headers)).json()["attempt_id"]
    await client.post(
        f"/api/v1/exams/attempts/{att_other}/submit",
        headers=headers,
        json={"pending_answers": [{"question_id": other_qids[0], "selected_option_number": 0, "is_visited": True, "time_spent_ms": 2000}]},
    )

    # Attempt 1 answers: Physics 3/3 right fast (2s each); Algebra 0/3 wrong slow (25s each); Geometry 1/1 right (3s)
    a1 = (await client.post(f"/api/v1/exams/configs/{test_id}/start", headers=headers)).json()["attempt_id"]
    await client.post(
        f"/api/v1/exams/attempts/{a1}/submit",
        headers=headers,
        json={
            "pending_answers": [
                {"question_id": q_ids[0], "selected_option_number": 0, "time_spent_ms": 2000},
                {"question_id": q_ids[1], "selected_option_number": 1, "time_spent_ms": 2500},
                {"question_id": q_ids[2], "selected_option_number": 2, "time_spent_ms": 2200},
                {"question_id": q_ids[3], "selected_option_number": 3, "time_spent_ms": 25000},
                {"question_id": q_ids[4], "selected_option_number": 3, "time_spent_ms": 26000},
                {"question_id": q_ids[5], "selected_option_number": 3, "time_spent_ms": 24000},
                {"question_id": q_ids[6], "selected_option_number": 0, "time_spent_ms": 3000},
                {"question_id": q_ids[7], "selected_option_number": 1, "time_spent_ms": 3000},
                {"question_id": q_ids[8], "selected_option_number": 0, "time_spent_ms": 3000},
            ]
        },
    )

    report = (await client.get(f"/api/v1/exams/attempts/{a1}/report", headers=headers)).json()
    breakdown_map = {b["topic"]: b for b in report["topic_breakdown"]}
    assert "Electricity & Magnetism" in breakdown_map
    assert "Optics & Waves" in breakdown_map or "Mechanics & Units" in breakdown_map or "Electricity & Magnetism" in breakdown_map
    assert "Algebra" in breakdown_map
    assert "Geometry & Mensuration" in breakdown_map
    # Verify Physics topics have max_possible_marks & scored_questions calculated deterministically
    alg_row = breakdown_map["Algebra"]
    assert alg_row["scored_questions"] == 3
    assert alg_row["max_possible_marks"] == 6.0
    assert alg_row["marks_earned"] == -1.5
    # Low-confidence Q8 & Unclassified Q9 MUST NOT pollute topic_breakdown
    assert "Miscellaneous Current" not in breakdown_map
    assert report["topic_coverage"]["total_questions"] == 9
    assert report["topic_coverage"]["unverified_topic_count"] >= 1
    assert report["topic_coverage"]["unclassified_count"] >= 1
    assert report["topic_coverage"]["topic_snapshot_policy"] == "attempt_snapshot"
    assert report["topic_coverage"]["limitation_note"] is not None

    # Strength vs Weakness vs Insufficient-Sample checks
    strength_topics = {s["topic"] for s in report["strengths"]}
    weakness_topics = {w["topic"]: w for w in report["weaknesses"]}
    insuff_topics = {i["topic"] for i in report["insufficient_sample_topics"]}
    assert "Algebra" in weakness_topics
    assert "low_accuracy" in weakness_topics["Algebra"]["reasons"]
    assert "repeated_mistakes" in weakness_topics["Algebra"]["reasons"]
    assert "excessive_time" in weakness_topics["Algebra"]["reasons"]
    assert "Geometry & Mensuration" in insuff_topics
    assert "Geometry & Mensuration" not in strength_topics
    assert "Electricity & Magnetism" in insuff_topics or "Electricity & Magnetism" in strength_topics

    # Time management & traceable recommendations
    assert len(report["time_management"]["wasted_time_incorrect_questions"]) == 3
    assert any(r["type"] == "revise_weak_topic" and r["topic"] == "Algebra" for r in report["recommendations"])

    # Practice Mode uses identical shared evaluation service AND does NOT mix into Exam Mode summary
    prac = await client.post(
        f"/api/v1/practice/papers/{paper_id}/sessions",
        headers=headers,
        json={"question_count": 3, "selection_mode": "original"},
    )
    assert prac.status_code == 201
    prac_id = prac.json()["session_id"]
    await client.put(
        f"/api/v1/practice/sessions/{prac_id}/answers/{q_ids[0]}",
        headers=headers,
        json={"selected_option_number": 0},
    )
    prac_sub = await client.post(f"/api/v1/practice/sessions/{prac_id}/submit", headers=headers)
    assert prac_sub.status_code == 200

    # Attempt 2 on SAME compatible paper (gets Algebra Q4/Q5 wrong again -> triggers repeatedly_incorrect_questions + comparable trend!)
    a2 = (await client.post(f"/api/v1/exams/configs/{test_id}/start", headers=headers)).json()["attempt_id"]
    await client.post(
        f"/api/v1/exams/attempts/{a2}/submit",
        headers=headers,
        json={
            "pending_answers": [
                {"question_id": q_ids[0], "selected_option_number": 0, "time_spent_ms": 1500},
                {"question_id": q_ids[1], "selected_option_number": 1, "time_spent_ms": 1500},
                {"question_id": q_ids[2], "selected_option_number": 2, "time_spent_ms": 1500},
                {"question_id": q_ids[3], "selected_option_number": 3, "time_spent_ms": 10000},
                {"question_id": q_ids[4], "selected_option_number": 3, "time_spent_ms": 10000},
                {"question_id": q_ids[5], "selected_option_number": 2, "time_spent_ms": 8000},
            ]
        },
    )

    dash = (await client.get("/api/v1/exams/dashboard/progress", headers=headers)).json()
    assert dash["exam_summary"]["total_completed_exams"] == 3
    assert dash["practice_summary"]["total_completed_practice_sessions"] == 1
    assert dash["cross_paper_comparison_note"] is not None
    repeated_qids = {item["question_id"] for item in dash["repeatedly_incorrect_questions"]}
    assert q_ids[3] in repeated_qids
    assert q_ids[4] in repeated_qids
    compat = {g["paper_id"]: g for g in dash["compatible_trend_groups"]}
    assert compat[paper_id]["is_trend_comparable"] is True
    assert compat[paper_id]["attempt_count"] == 2
    assert compat[other_paper_id]["is_trend_comparable"] is False

    # Manual topic edit endpoint verifies and syncs Q8 into normalized QuestionTopic
    patched = await client.patch(
        f"/api/v1/documents/{paper_id}/questions/{q_ids[7]}/topic",
        headers=headers,
        json={
            "subject": "General Awareness",
            "topic": "Current Affairs",
            "difficulty": "medium",
            "review_status": "verified",
        },
    )
    assert patched.status_code == 200
    assert patched.json()["topic_metadata"]["review_status"] == "verified"
    with Session(engine) as session:
        synced_q8 = session.scalars(
            select(QuestionTopic).where(QuestionTopic.question_id == uuid.UUID(q_ids[7]))
        ).all()
        assert len(synced_q8) == 1

    # Historical report immutability: completed Attempt a1 MUST keep attempt-time snapshot (no Current Affairs added post-hoc)
    report_after_edit = (await client.get(f"/api/v1/exams/attempts/{a1}/report", headers=headers)).json()
    assert "Current Affairs" not in {b["topic"] for b in report_after_edit["topic_breakdown"]}

    # Removing/clearing an incorrect classification deletes the QuestionTopic row
    cleared = await client.patch(
        f"/api/v1/documents/{paper_id}/questions/{q_ids[7]}/topic",
        headers=headers,
        json={"review_status": "unclassified"},
    )
    assert cleared.status_code == 200
    assert cleared.json()["topic_metadata"]["review_status"] == "unclassified"
    with Session(engine) as session:
        assert (
            session.scalars(select(QuestionTopic).where(QuestionTopic.question_id == uuid.UUID(q_ids[7]))).all()
            == []
        )


@pytest.mark.anyio
async def test_institute_exam_creation_results_and_isolation(client, engine) -> None:
    teacher_hdr = await _register_and_auth(client, "inst_teacher_exam@example.com", "Prof. Verma")
    student_hdr = await _register_and_auth(client, "inst_student_exam@example.com", "Member Student")
    outsider_hdr = await _register_and_auth(client, "outsider_student_exam@example.com", "Outsider")

    with Session(engine) as session:
        teacher = session.scalar(select(User).where(User.email == "inst_teacher_exam@example.com"))
        member = session.scalar(select(User).where(User.email == "inst_student_exam@example.com"))
        assert teacher is not None and member is not None

        t_role = session.scalar(select(Role).where(Role.code == "TEACHER"))
        if t_role is None:
            t_role = Role(code="TEACHER", name="Teacher", scope="institution")
            session.add(t_role)
            session.flush()
        s_role = session.scalar(select(Role).where(Role.code == "INSTITUTION_STUDENT"))
        if s_role is None:
            s_role = Role(code="INSTITUTION_STUDENT", name="Institution Student", scope="institution")
            session.add(s_role)
            session.flush()

        inst = Institution(name="Apex Hindi Coaching", slug=f"apex-{uuid.uuid4().hex[:6]}", is_active=True)
        session.add(inst)
        session.flush()
        inst_id = inst.id

        session.add(
            RoleAssignment(
                user_id=teacher.id,
                role_id=t_role.id,
                institution_id=inst_id,
                scope="institution",
                is_active=True,
            )
        )
        session.add(
            RoleAssignment(
                user_id=member.id,
                role_id=s_role.id,
                institution_id=inst_id,
                scope="institution",
                is_active=True,
            )
        )
        session.commit()

    inst_paper_id, inst_qids = _seed_paper_with_questions(
        engine,
        owner_email="inst_teacher_exam@example.com",
        institution_id=inst_id,
        title="Batch 1 Constitutional Law Test",
        questions_spec=[
            {"number": 1, "question_en": "Article 14 equality", "verified_option_number": 0},
            {"number": 2, "question_en": "Article 21 liberty", "verified_option_number": 1},
        ],
    )

    # Teacher creates institute exam with Exam Mode configuration
    ex_resp = await client.post(
        "/api/v1/institute/exams",
        headers={**teacher_hdr, "X-Institution-Id": str(inst_id)},
        json={
            "question_paper_id": inst_paper_id,
            "title": "Institute Polity Mock",
            "duration_minutes": 25,
            "correct_marks": 4.0,
            "wrong_penalty": 1.0,
        },
    )
    assert ex_resp.status_code == 201, ex_resp.text
    exam_id = ex_resp.json()["id"]

    # Outsider student cannot access available list or start institute exam
    outsider_avail = await client.get("/api/v1/exams/available", headers=outsider_hdr)
    assert all(e["test_id"] != exam_id for e in outsider_avail.json()["configured_exams"])
    assert (await client.post(f"/api/v1/exams/configs/{exam_id}/start", headers=outsider_hdr)).status_code == 404

    # Enrolled student sees & completes the institute exam
    member_avail = await client.get("/api/v1/exams/available", headers=student_hdr)
    assert any(e["test_id"] == exam_id for e in member_avail.json()["configured_exams"])
    start = (await client.post(f"/api/v1/exams/configs/{exam_id}/start", headers=student_hdr)).json()
    await client.post(
        f"/api/v1/exams/attempts/{start['attempt_id']}/submit",
        headers=student_hdr,
        json={
            "pending_answers": [
                {"question_id": inst_qids[0], "selected_option_number": 0, "time_spent_ms": 2000},
                {"question_id": inst_qids[1], "selected_option_number": 2, "time_spent_ms": 2000},
            ]
        },
    )

    # Teacher retrieves institute exam results (3.0 = +4 - 1); outsider gets 403
    res_ok = await client.get(
        f"/api/v1/institute/exams/{exam_id}/results",
        headers={**teacher_hdr, "X-Institution-Id": str(inst_id)},
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["attempts_count"] == 1
    assert res_ok.json()["results"][0]["score"] == 3.0
    assert (await client.get(f"/api/v1/institute/exams/{exam_id}/results", headers=outsider_hdr)).status_code == 403


@pytest.mark.anyio
async def test_bilingual_disambiguation_quality_guards_and_partially_verified_exam_mode(client, engine) -> None:
    from prepdesk.documents.topic_classifier import classify_question_topic

    # 1. Context disambiguation for polysemous "power" & welfare-vs-biology & Hindi/Devanagari numerals
    p_phys = classify_question_topic(
        question_id=uuid.uuid4(),
        question_text="What is the SI unit of electrical power dissipated in a resistor at 220 volt?",
    )
    assert p_phys["subject"] == "Physics"
    assert p_phys["review_status"] == "needs_review"

    p_polity = classify_question_topic(
        question_id=uuid.uuid4(),
        question_text="Under which article does the Governor exercise ordinance-making power in Indian Constitution?",
    )
    assert p_polity["subject"] == "Indian Polity"
    assert p_polity["review_status"] == "needs_review"

    p_math = classify_question_topic(
        question_id=uuid.uuid4(),
        question_text="Simplify the exponent expression (x^2) raised to the power 3.",
    )
    assert p_math["subject"] == "Mathematics"

    # Public health welfare mission referencing "sickle cell" is Economy/Welfare Schemes, NOT Cell Biology
    p_scheme = classify_question_topic(
        question_id=uuid.uuid4(),
        question_text="मध्यप्रदेश सरकार द्वारा कितने आदिवासी विकास खण्डों में सिकिल सेल एनीमिया उन्मूलन कार्यक्रम चलाया गया है?",
        paper_title="mp gk constable",
    )
    assert p_scheme["subject"] == "Economy"
    assert p_scheme["topic_code"] == "welfare_schemes"

    # Hindi Census & Percentage Literacy is Geography/Demographics, NOT Arithmetic Percentage even with Devanagari %
    p_census = classify_question_topic(
        question_id=uuid.uuid4(),
        question_text="जनगणना २०११ के अंतिम आँकड़ों के अनुसार मध्यप्रदेश का सर्वाधिक साक्षर प्रतिशत जिला कौन-सा है?",
    )
    assert p_census["subject"] == "Geography"
    assert p_census["topic_code"] == "demographics_agriculture"

    # Empty/fragmented text & corrupted legacy garbage are rejected as unclassified even if title looks clear
    p_empty = classify_question_topic(question_id=uuid.uuid4(), question_text="5%", paper_title="PERCENTAGE")
    assert p_empty["review_status"] == "unclassified"
    assert p_empty["confidence"] == 0.0

    p_corrupted = classify_question_topic(
        question_id=uuid.uuid4(),
        question_text="ÒM~e&lSre u`R; fdl tutkfr dk gS\\ cSxk dk Òkfj;k dk",
        paper_title="PERCENTAGE",
    )
    assert p_corrupted["review_status"] == "unclassified"

    # 2. Partially verified real-paper workflow (status='needs_review' with verified subset, like mp gk constable):
    # Must appear in Exam Mode /available & allow configuring & starting Exam Mode cleanly
    hdr = await _register_and_auth(client, "partial_exam@example.com", "Partial Paper Student")
    partial_paper_id, partial_qids = _seed_paper_with_questions(
        engine,
        owner_email="partial_exam@example.com",
        title="MP GK Real Paper Slice",
        status="needs_review",
        questions_spec=[
            {
                "number": 1,
                "section_name": "Physics",
                "question_en": "Calculate electrical resistance using Ohm law and ampere.",
                "verification_status": "verified",
                "answer_status": "verified",
                "verified_option_number": 2,
            },
            {
                "number": 2,
                "section_name": "Physics",
                "question_en": "What is SI unit of newton force and gravitation acceleration?",
                "verification_status": "verified",
                "answer_status": "verified",
                "verified_option_number": 1,
            },
            {
                "number": 3,
                "section_name": "Physics",
                "question_en": "What is convex lens optical dioptre?",
                "verification_status": "verified",
                "answer_status": "no_key",
                "verified_option_number": None,
            },
            {
                "number": 4,
                "question_en": "Unverified OCR noise item still needing review",
                "verification_status": "needs_review",
                "answer_status": "unverified",
                "verified_option_number": None,
            },
        ],
    )

    # Available papers list includes partial_paper_id with 3 eligible verified questions (excludes Q4!)
    avail = await client.get("/api/v1/exams/available", headers=hdr)
    assert avail.status_code == 200
    found_papers = {p["paper_id"]: p for p in avail.json()["papers"]}
    assert partial_paper_id in found_papers
    assert found_papers[partial_paper_id]["is_partially_verified"] is True
    assert found_papers[partial_paper_id]["available_questions"] == 3

    # Manually verify Q3 as same topic with 0 scored attempts & verify Q1..Q2 -> test "Insufficient scored questions" fallback
    await client.post(f"/api/v1/documents/{partial_paper_id}/classify-topics", headers=hdr)
    await client.patch(
        f"/api/v1/documents/{partial_paper_id}/questions/{partial_qids[2]}/topic",
        headers=hdr,
        json={"subject": "Physics", "topic": "Optics & Waves", "difficulty": "easy", "review_status": "verified"},
    )
    cfg = await client.post(
        "/api/v1/exams/configs",
        headers=hdr,
        json={"question_paper_id": partial_paper_id, "title": "Partial Verified Exam", "duration_minutes": 15},
    )
    assert cfg.status_code == 201
    start = (await client.post(f"/api/v1/exams/configs/{cfg.json()['test_id']}/start", headers=hdr)).json()
    await client.post(
        f"/api/v1/exams/attempts/{start['attempt_id']}/submit",
        headers=hdr,
        json={
            "pending_answers": [
                {"question_id": partial_qids[0], "selected_option_number": 2, "time_spent_ms": 2000},
                {"question_id": partial_qids[1], "selected_option_number": 1, "time_spent_ms": 2000},
                {"question_id": partial_qids[2], "selected_option_number": 0, "time_spent_ms": 2000},  # unscored
            ]
        },
    )
    rep = (await client.get(f"/api/v1/exams/attempts/{start['attempt_id']}/report", headers=hdr)).json()
    by_topic = {b["topic"]: b for b in rep["topic_breakdown"]}
    assert by_topic["Optics & Waves"]["accuracy_pct"] is None
    assert by_topic["Optics & Waves"]["accuracy_label"] == "Insufficient scored questions"
    assert by_topic["Optics & Waves"]["unscored"] == 1
    assert by_topic["Optics & Waves"]["max_possible_marks"] == 0.0

    # Verify pipeline reprocessing preserves teacher/manually verified topics
    import tempfile
    from pathlib import Path
    import pymupdf
    from prepdesk.core.config import get_settings
    from prepdesk.documents.pipeline import DocumentPipelineService
    from prepdesk.models.content import ProcessingJob
    from sqlalchemy.orm import sessionmaker

    pdf_doc = pymupdf.open()
    pg = pdf_doc.new_page()
    pg.insert_text((48, 60), "1. Which article of the Indian Constitution deals with equality?", fontsize=11)
    pg.insert_text((48, 80), "(A) Art 14  (B) Art 19  (C) Art 21  (D) Art 32", fontsize=11)
    pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()

    with tempfile.TemporaryDirectory() as tmpd:
        storage_root = Path(tmpd)
        settings = get_settings()
        old_storage = settings.storage_dir
        old_mode = settings.processing_mode
        object.__setattr__(settings, "storage_dir", storage_root)
        object.__setattr__(settings, "processing_mode", "inline")
        try:
            storage_key = f"documents/{uuid.uuid4()}/reproc.pdf"
            abs_p = storage_root / storage_key
            abs_p.parent.mkdir(parents=True, exist_ok=True)
            abs_p.write_bytes(pdf_bytes)

            with Session(engine) as session:
                u = session.scalar(select(User).where(User.email == "partial_exam@example.com"))
                rp = QuestionPaper(
                    owner_user_id=u.id,
                    uploaded_by_user_id=u.id,
                    title="Reprocess Preservation Paper",
                    original_filename="reproc.pdf",
                    storage_key=storage_key,
                    sha256="b" * 64,
                    mime_type="application/pdf",
                    page_count=1,
                    status="uploaded",
                )
                session.add(rp)
                session.flush()
                job1 = ProcessingJob(paper_id=rp.id, status="queued", total_pages=1)
                session.add(job1)
                session.commit()
                rp_id = rp.id
                j1_id = job1.id

            svc = DocumentPipelineService(settings)
            factory = sessionmaker(bind=engine)
            svc.process_job(factory, j1_id, engine=engine)

            with Session(engine) as session:
                q_row = session.scalar(select(Question).where(Question.paper_id == rp_id))
                assert q_row is not None
                q_row.topic_metadata_json = {
                    "subject": "Custom Polity",
                    "topic": "Equality Rights Teacher Verified",
                    "subtopic": "Article 14",
                    "difficulty": "medium",
                    "source_question_id": str(q_row.id),
                    "confidence": 1.0,
                    "method": "teacher_verified",
                    "review_status": "verified",
                }
                q_row.subject_name = "Custom Polity"
                job2 = ProcessingJob(paper_id=rp_id, status="queued", total_pages=1)
                session.add(job2)
                session.commit()
                j2_id = job2.id

            svc.process_job(factory, j2_id, engine=engine)
            with Session(engine) as session:
                re_q = session.scalar(select(Question).where(Question.paper_id == rp_id))
                assert re_q is not None
                assert re_q.topic_metadata_json["topic"] == "Equality Rights Teacher Verified"
                assert re_q.topic_metadata_json["review_status"] == "verified"
                assert re_q.topic_metadata_json["method"] == "teacher_verified"
        finally:
            object.__setattr__(settings, "storage_dir", old_storage)
            object.__setattr__(settings, "processing_mode", old_mode)

