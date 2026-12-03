from collections import defaultdict
from datetime import UTC, datetime, timedelta
from decimal import Decimal
import random
from time import monotonic
from typing import Any
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from prepdesk.api.v1.documents import _get_owned_paper
from prepdesk.api.v1.practice import _get_accessible_paper, _get_eligible_questions
from prepdesk.api.v1.schemas import (
    ExamConfigCreateRequest,
    IntegrityPolicyConfig,
    RecordIntegrityEventRequest,
    SaveExamAnswerRequest,
    SubmitExamRequest,
)
from prepdesk.core.security import get_current_user
from prepdesk.db.session import get_db_session
from prepdesk.models.activity import SecurityEvent, TopicPerformance
from prepdesk.models.assessment import Attempt, AttemptAnswer, Test, TestQuestion
from prepdesk.models.catalog import Subject, Topic
from prepdesk.models.content import Question, QuestionPaper
from prepdesk.models.identity import RoleAssignment, User
from prepdesk.services.evaluation import evaluate_attempt
from prepdesk.services.reporting import MIN_RELIABLE_TOPIC_SAMPLE

router = APIRouter(prefix="/exams", tags=["exams"])

_INTEGRITY_VIOLATION_TYPES = {
    "visibility_hidden",
    "window_blur",
    "fullscreen_exit",
    "tab_switch",
    "copy_attempt",
    "paste_attempt",
    "context_menu_attempt",
    "route_leave_attempt",
}

_EVENT_RATE_LIMIT: dict[str, list[float]] = {}


def _check_event_rate_limit(key: str, limit_per_minute: int = 60) -> None:
    now = monotonic()
    recent = [ts for ts in _EVENT_RATE_LIMIT.get(key, []) if now - ts < 60]
    if len(recent) >= limit_per_minute:
        _EVENT_RATE_LIMIT[key] = recent
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many integrity events reported in a short window.",
        )
    recent.append(now)
    _EVENT_RATE_LIMIT[key] = recent
    if len(_EVENT_RATE_LIMIT) > 2048:
        for stale_key in [k for k, vals in _EVENT_RATE_LIMIT.items() if not vals or now - vals[-1] >= 60]:
            _EVENT_RATE_LIMIT.pop(stale_key, None)


def _parse_uuid(raw: str, label: str = "Resource") -> uuid.UUID:
    try:
        return uuid.UUID(raw)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found.") from error


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def _get_accessible_test(session: Session, user: User, test_id_raw: str) -> Test:
    test_uuid = _parse_uuid(test_id_raw, "Exam configuration")
    test = session.scalar(
        select(Test)
        .where(Test.id == test_uuid)
        .options(selectinload(Test.question_links).selectinload(TestQuestion.question).selectinload(Question.options))
    )
    if test is None or not test.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam configuration not found.")

    if test.owner_user_id == user.id:
        return test

    if test.institution_id is not None:
        membership = session.scalar(
            select(RoleAssignment).where(
                RoleAssignment.user_id == user.id,
                RoleAssignment.institution_id == test.institution_id,
                RoleAssignment.is_active.is_(True),
            )
        )
        if membership is not None:
            return test

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam configuration not found.")


def _get_owned_exam_attempt(session: Session, user: User, attempt_id_raw: str, *, lock_row: bool = False) -> Attempt:
    attempt_uuid = _parse_uuid(attempt_id_raw, "Exam attempt")
    stmt = (
        select(Attempt)
        .where(Attempt.id == attempt_uuid, Attempt.user_id == user.id, Attempt.mode == "exam")
        .options(selectinload(Attempt.answers), selectinload(Attempt.test).selectinload(Test.question_links))
    )
    if lock_row and session.bind is not None and session.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    attempt = session.scalar(stmt)
    if attempt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")
    return attempt


def _auto_expire_if_needed(session: Session, attempt: Attempt) -> bool:
    """Server-authoritative check: if active attempt is past deadline, atomically finalize as time_expired."""
    if attempt.status != "in_progress":
        return False
    deadline = _as_utc(attempt.deadline_at)
    if deadline is None:
        return False
    now = datetime.now(UTC)
    if now >= deadline:
        evaluate_attempt(session, attempt, submission_reason="time_expired")
        session.commit()
        return True
    return False


def _default_exam_instructions(title: str, duration_min: int, total_q: int, policy: dict[str, Any]) -> str:
    fs_note = (
        "Fullscreen examination view is enabled by policy; avoid exiting fullscreen during active answers."
        if policy.get("fullscreen_required", True)
        else "Fullscreen mode is optional for this exam."
    )
    return (
        f"Exam: {title}\n"
        f"- Total Questions: {total_q} | Allowed Duration: {duration_min} minutes (server-authoritative timer).\n"
        "- Do not refresh or leave the exam window unnecessarily; your timer continues running on the server.\n"
        f"- {fs_note}\n"
        f"- Maximum allowed integrity violations before automatic submission: {policy.get('max_total_violations', 3)} "
        "(browser visibility, focus loss, fullscreen exits, or restricted copy/paste attempts are logged).\n"
        "- Browser monitoring records page-level events cleanly; accidental brief interruptions trigger warnings before escalation."
    )


def build_test_config_dict(
    *,
    paper: QuestionPaper,
    eligible_questions: list[Question],
    title: str,
    description: str | None,
    duration_minutes: int,
    question_count: int | None,
    correct_marks: float,
    wrong_penalty: float,
    unanswered_marks: float,
    section_marking: dict[str, Any] | None,
    randomize_questions: bool,
    allow_unkeyed_questions: bool,
    instructions_text: str | None,
    available_from: datetime | None,
    available_until: datetime | None,
    integrity_policy: dict[str, Any] | None,
    owner_user_id: uuid.UUID | None,
    institution_id: uuid.UUID | None,
    created_by_user_id: uuid.UUID,
    session: Session,
) -> Test:
    if paper.status in {"uploaded", "processing", "failed", "archived"}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Question paper must finish processing and review before configuring an exam.",
        )

    if not eligible_questions:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="No verified or practice-ready questions exist on this paper.",
        )

    verified_key_count = sum(
        1 for q in eligible_questions if q.answer_status == "verified" and q.verified_option_number is not None
    )
    if verified_key_count == 0 and not allow_unkeyed_questions:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "This paper has no verified answer key. Enable 'allow_unkeyed_questions' explicitly "
                "if you intend to run an unscored exam."
            ),
        )

    count = question_count if question_count is not None else len(eligible_questions)
    if count < 1 or count > len(eligible_questions):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"question_count must be between 1 and {len(eligible_questions)}.",
        )

    if available_from and available_until and _as_utc(available_until) <= _as_utc(available_from):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="available_until must be later than available_from.",
        )

    policy_dict = integrity_policy or IntegrityPolicyConfig().model_dump()
    instructions = (
        instructions_text.strip()
        if instructions_text and instructions_text.strip()
        else _default_exam_instructions(title.strip(), duration_minutes, count, policy_dict)
    )

    sections_summary = sorted({q.section_name for q in eligible_questions[:count] if q.section_name})
    normalized_sec_marking: dict[str, dict[str, float]] = {}
    if section_marking:
        for k, v in section_marking.items():
            if hasattr(v, "model_dump"):
                normalized_sec_marking[k] = v.model_dump()
            elif isinstance(v, dict):
                normalized_sec_marking[k] = v

    selected = eligible_questions[:count]
    test = Test(
        owner_user_id=owner_user_id,
        institution_id=institution_id,
        created_by_user_id=created_by_user_id,
        question_paper_id=paper.id,
        title=title.strip()[:200],
        description=description.strip()[:1000] if description else None,
        correct_marks=Decimal(str(correct_marks)),
        wrong_penalty=Decimal(str(wrong_penalty)),
        unanswered_marks=Decimal(str(unanswered_marks)),
        duration_seconds=duration_minutes * 60,
        is_active=True,
        exam_mode_config_json={
            "instructions_text": instructions,
            "randomize_questions": bool(randomize_questions),
            "allow_unkeyed_questions": bool(allow_unkeyed_questions),
            "available_from": available_from.isoformat() if available_from else None,
            "available_until": available_until.isoformat() if available_until else None,
            "sections": sections_summary,
            "section_marking": normalized_sec_marking,
            "integrity_policy": policy_dict,
        },
    )
    session.add(test)
    session.flush()

    for idx, q in enumerate(selected):
        session.add(TestQuestion(test_id=test.id, question_id=q.id, position=idx))
    return test


def _serialize_test_config(session: Session, user: User, test: Test) -> dict[str, Any]:
    cfg = test.exam_mode_config_json or {}
    links = sorted(test.question_links, key=lambda l: l.position)
    max_marks = Decimal("0.00")
    unkeyed_count = 0
    sections_set: set[str] = set()
    sec_marking = cfg.get("section_marking") or {}

    for link in links:
        q = link.question
        if q is None:
            continue
        if q.section_name:
            sections_set.add(q.section_name)
        if q.answer_status == "verified" and q.verified_option_number is not None:
            sec_rule = sec_marking.get(q.section_name) if q.section_name else None
            q_marks = Decimal(str(sec_rule.get("correct_marks"))) if isinstance(sec_rule, dict) and "correct_marks" in sec_rule else Decimal(str(test.correct_marks))
            max_marks += q_marks
        else:
            unkeyed_count += 1

    active_attempt = session.scalar(
        select(Attempt).where(
            Attempt.user_id == user.id,
            Attempt.test_id == test.id,
            Attempt.mode == "exam",
            Attempt.status == "in_progress",
        )
    )
    active_attempt_id: str | None = None
    if active_attempt is not None:
        if _auto_expire_if_needed(session, active_attempt):
            active_attempt = None
        else:
            active_attempt_id = str(active_attempt.id)

    now = datetime.now(UTC)
    avail_from = _as_utc(datetime.fromisoformat(cfg["available_from"])) if cfg.get("available_from") else None
    avail_until = _as_utc(datetime.fromisoformat(cfg["available_until"])) if cfg.get("available_until") else None
    is_within_window = True
    if avail_from and now < avail_from:
        is_within_window = False
    if avail_until and now > avail_until:
        is_within_window = False

    return {
        "test_id": str(test.id),
        "title": test.title,
        "description": test.description,
        "question_paper_id": str(test.question_paper_id) if test.question_paper_id else None,
        "institution_id": str(test.institution_id) if test.institution_id else None,
        "total_questions": len(links),
        "unkeyed_questions_count": unkeyed_count,
        "duration_minutes": (test.duration_seconds or 0) // 60,
        "duration_seconds": test.duration_seconds,
        "max_marks": float(max_marks),
        "correct_marks": float(test.correct_marks),
        "wrong_penalty": float(test.wrong_penalty),
        "unanswered_marks": float(test.unanswered_marks),
        "sections": sorted(sections_set) or cfg.get("sections", []),
        "section_marking": sec_marking,
        "randomize_questions": bool(cfg.get("randomize_questions", False)),
        "allow_unkeyed_questions": bool(cfg.get("allow_unkeyed_questions", False)),
        "instructions_text": cfg.get("instructions_text"),
        "available_from": cfg.get("available_from"),
        "available_until": cfg.get("available_until"),
        "is_available_now": is_within_window,
        "integrity_policy": cfg.get("integrity_policy") or IntegrityPolicyConfig().model_dump(),
        "active_attempt_id": active_attempt_id,
        "created_at": test.created_at,
    }


def _compute_integrity_status(session: Session, attempt: Attempt) -> dict[str, Any]:
    cfg = (attempt.test.exam_mode_config_json if attempt.test else None) or {}
    policy = cfg.get("integrity_policy") or IntegrityPolicyConfig().model_dump()
    events = session.scalars(
        select(SecurityEvent)
        .where(SecurityEvent.attempt_id == attempt.id)
        .order_by(SecurityEvent.occurred_at.asc())
    ).all()

    counts: dict[str, int] = defaultdict(int)
    total_violations = 0
    for ev in events:
        counts[ev.event_type] += 1
        if ev.event_type in _INTEGRITY_VIOLATION_TYPES:
            total_violations += 1

    tab_switches = counts["tab_switch"] + counts["visibility_hidden"]
    fullscreen_exits = counts["fullscreen_exit"]
    focus_losses = counts["window_blur"]
    max_total = int(policy.get("max_total_violations", 3))
    remaining = max(0, max_total - total_violations)

    breach_reason: str | None = None
    if policy.get("auto_submit_on_violation", True):
        if total_violations >= max_total:
            breach_reason = f"Maximum allowed integrity violations ({max_total}) reached."
        elif tab_switches > int(policy.get("max_tab_switches", 2)):
            breach_reason = f"Maximum allowed tab switches ({policy.get('max_tab_switches', 2)}) exceeded."
        elif fullscreen_exits > int(policy.get("max_fullscreen_exits", 2)):
            breach_reason = f"Maximum allowed fullscreen exits ({policy.get('max_fullscreen_exits', 2)}) exceeded."
        elif focus_losses > int(policy.get("max_focus_losses", 3)):
            breach_reason = f"Maximum allowed focus-loss events ({policy.get('max_focus_losses', 3)}) exceeded."

    warning_thresh = int(policy.get("warning_threshold", 1))
    if breach_reason:
        warning_level = "auto_submitted"
    elif total_violations >= max(1, max_total - 1):
        warning_level = "final_warning"
    elif total_violations >= warning_thresh:
        warning_level = "warning"
    else:
        warning_level = "none"

    return {
        "total_violations": total_violations,
        "max_total_violations": max_total,
        "remaining_allowance": remaining,
        "counts": dict(counts),
        "warning_level": warning_level,
        "breach_reason": breach_reason,
        "policy": policy,
        "audit_log": [
            {
                "id": str(ev.id),
                "event_type": ev.event_type,
                "occurred_at": ev.occurred_at.isoformat() if ev.occurred_at else None,
                "metadata": ev.metadata_json or {},
            }
            for ev in events
        ],
    }


def _serialize_active_exam_attempt(session: Session, attempt: Attempt) -> dict[str, Any]:
    """Serialize active attempt WITHOUT ever revealing answers, correctness, or explanations."""
    now = datetime.now(UTC)
    deadline = _as_utc(attempt.deadline_at)
    remaining_seconds = max(0, int((deadline - now).total_seconds())) if deadline else 0

    position_by_qid = {
        link.question_id: link.position for link in (attempt.test.question_links if attempt.test else [])
    }
    ordered_answers = sorted(
        attempt.answers,
        key=lambda a: position_by_qid.get(a.question_id, int((a.question_snapshot or {}).get("position", 0))),
    )

    items: list[dict[str, Any]] = []
    answered_count = 0
    marked_count = 0
    visited_count = 0
    for idx, ans in enumerate(ordered_answers):
        snap = ans.question_snapshot or {}
        if ans.selected_option_number is not None:
            answered_count += 1
        if ans.is_marked_for_review:
            marked_count += 1
        if ans.is_visited or ans.selected_option_number is not None:
            visited_count += 1

        if ans.selected_option_number is not None and ans.is_marked_for_review:
            palette_state = "answered_marked"
        elif ans.is_marked_for_review:
            palette_state = "marked"
        elif ans.selected_option_number is not None:
            palette_state = "answered"
        elif ans.is_visited:
            palette_state = "visited_unanswered"
        else:
            palette_state = "not_visited"

        items.append(
            {
                "question_id": str(ans.question_id),
                "position": idx,
                "source_question_number": snap.get("source_question_number"),
                "section_name": snap.get("section_name"),
                "question_hi": snap.get("question_hi"),
                "question_en": snap.get("question_en"),
                "language": snap.get("language", "unknown"),
                "passage_text": snap.get("passage_text"),
                "source_images": snap.get("source_images") or [],
                "options": snap.get("options") or [],
                "selected_option_number": ans.selected_option_number,
                "is_marked_for_review": bool(ans.is_marked_for_review),
                "is_visited": bool(ans.is_visited),
                "palette_state": palette_state,
                "time_spent_ms": ans.time_spent_ms,
            }
        )

    integrity_info = _compute_integrity_status(session, attempt)
    cfg = (attempt.test.exam_mode_config_json if attempt.test else None) or {}
    return {
        "attempt_id": str(attempt.id),
        "test_id": str(attempt.test_id),
        "paper_id": str(attempt.test.question_paper_id) if attempt.test and attempt.test.question_paper_id else None,
        "exam_title": attempt.test.title if attempt.test else "Exam",
        "mode": attempt.mode,
        "status": attempt.status,
        "submission_reason": attempt.submission_reason,
        "server_now": now.isoformat(),
        "started_at": attempt.started_at.isoformat() if attempt.started_at else None,
        "deadline_at": deadline.isoformat() if deadline else None,
        "duration_seconds": attempt.test.duration_seconds if attempt.test else None,
        "remaining_seconds": remaining_seconds,
        "correct_marks": float(attempt.correct_marks_snapshot),
        "wrong_penalty": float(attempt.wrong_penalty_snapshot),
        "unanswered_marks": float(attempt.unanswered_marks_snapshot),
        "instructions_text": cfg.get("instructions_text"),
        "integrity_policy": integrity_info["policy"],
        "integrity_status": {
            "total_violations": integrity_info["total_violations"],
            "max_total_violations": integrity_info["max_total_violations"],
            "remaining_allowance": integrity_info["remaining_allowance"],
            "warning_level": integrity_info["warning_level"],
            "counts": integrity_info["counts"],
        },
        "summary": {
            "total_questions": len(items),
            "answered_count": answered_count,
            "unanswered_count": len(items) - answered_count,
            "marked_for_review_count": marked_count,
            "visited_count": visited_count,
        },
        "questions": items,
    }


@router.get("/available")
def list_available_exams(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    """List verified papers ready to configure AND configured formal exams (owner or institute member)."""
    inst_ids = session.scalars(
        select(RoleAssignment.institution_id).where(
            RoleAssignment.user_id == user.id,
            RoleAssignment.institution_id.is_not(None),
            RoleAssignment.is_active.is_(True),
        )
    ).all()

    papers = session.scalars(
        select(QuestionPaper)
        .where(
            QuestionPaper.status.notin_(["uploaded", "processing", "failed", "archived"]),
            (QuestionPaper.owner_user_id == user.id)
            | (QuestionPaper.institution_id.in_(inst_ids) if inst_ids else False),
        )
        .order_by(QuestionPaper.uploaded_at.desc())
    ).all()

    paper_items: list[dict[str, Any]] = []
    for p in papers:
        eligible = _get_eligible_questions(session, p)
        if not eligible:
            continue
        playable_all = _get_eligible_questions(session, p, include_unverified=True)
        verified_keys = sum(1 for q in eligible if q.answer_status == "verified" and q.verified_option_number is not None)
        scheme = p.marking_scheme_json or {}
        paper_items.append(
            {
                "paper_id": str(p.id),
                "title": p.title,
                "exam_name": p.exam_name,
                "exam_year": p.exam_year,
                "institution_id": str(p.institution_id) if p.institution_id else None,
                "status": p.status,
                "is_partially_verified": p.status not in {"published", "verified", "ready"},
                "available_questions": len(eligible),
                "total_playable_questions": len(playable_all),
                "using_unverified_questions": any(
                    q.verification_status not in {"verified", "published"} for q in eligible
                ),
                "verified_answers_count": verified_keys,
                "has_verified_keys": verified_keys > 0,
                "default_correct_marks": float(scheme.get("correct_marks") or 1.0),
                "default_wrong_penalty": float(scheme.get("wrong_penalty") or 0.0),
                "instructions_text": p.instructions_text,
            }
        )

    configured_tests = session.scalars(
        select(Test)
        .where(
            Test.is_active.is_(True),
            Test.duration_seconds.is_not(None),
            Test.exam_mode_config_json.is_not(None),
            (Test.owner_user_id == user.id)
            | (Test.institution_id.in_(inst_ids) if inst_ids else False),
        )
        .options(selectinload(Test.question_links).selectinload(TestQuestion.question))
        .order_by(Test.created_at.desc())
        .limit(50)
    ).all()

    return {
        "papers": paper_items,
        "configured_exams": [_serialize_test_config(session, user, t) for t in configured_tests],
    }


@router.post("/configs", status_code=status.HTTP_201_CREATED)
def create_student_exam_config(
    payload: ExamConfigCreateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_accessible_paper(session, user, str(payload.question_paper_id))
    if paper.owner_user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Students can configure personal exams only for their own papers.",
        )

    eligible = _get_eligible_questions(session, paper, include_unverified=payload.include_unverified)
    test = build_test_config_dict(
        paper=paper,
        eligible_questions=eligible,
        title=payload.title,
        description=payload.description,
        duration_minutes=payload.duration_minutes,
        question_count=payload.question_count,
        correct_marks=payload.correct_marks,
        wrong_penalty=payload.wrong_penalty,
        unanswered_marks=payload.unanswered_marks,
        section_marking=payload.section_marking,
        randomize_questions=payload.randomize_questions,
        allow_unkeyed_questions=payload.allow_unkeyed_questions,
        instructions_text=payload.instructions_text,
        available_from=payload.available_from,
        available_until=payload.available_until,
        integrity_policy=payload.integrity_policy.model_dump(),
        owner_user_id=user.id,
        institution_id=None,
        created_by_user_id=user.id,
        session=session,
    )
    session.commit()
    loaded = _get_accessible_test(session, user, str(test.id))
    return _serialize_test_config(session, user, loaded)


@router.get("/configs/{test_id}")
def get_exam_config(
    test_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    test = _get_accessible_test(session, user, test_id)
    return _serialize_test_config(session, user, test)


@router.post("/configs/{test_id}/start", status_code=status.HTTP_201_CREATED)
def start_or_resume_exam(
    test_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    test = _get_accessible_test(session, user, test_id)
    if not test.duration_seconds or test.duration_seconds <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Exam duration must be configured before starting Exam Mode.",
        )

    cfg = test.exam_mode_config_json or {}
    now = datetime.now(UTC)
    avail_from = _as_utc(datetime.fromisoformat(cfg["available_from"])) if cfg.get("available_from") else None
    avail_until = _as_utc(datetime.fromisoformat(cfg["available_until"])) if cfg.get("available_until") else None
    if avail_from and now < avail_from:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This exam window has not opened yet.")
    if avail_until and now > avail_until:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This exam availability window has closed.")

    # Enforce single active in-progress attempt per exam (prevents resetting timer across reloads/tabs)
    existing = session.scalar(
        select(Attempt)
        .where(
            Attempt.user_id == user.id,
            Attempt.test_id == test.id,
            Attempt.mode == "exam",
            Attempt.status == "in_progress",
        )
        .options(selectinload(Attempt.answers), selectinload(Attempt.test).selectinload(Test.question_links))
    )
    if existing is not None:
        if _auto_expire_if_needed(session, existing):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Your active exam time expired and was finalized. Review your exam report before starting a new attempt.",
            )
        return _serialize_active_exam_attempt(session, existing)

    links = sorted(test.question_links, key=lambda l: l.position)
    questions = [link.question for link in links if link.question is not None]
    if not questions:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Exam contains zero questions.")

    allow_unkeyed = bool(cfg.get("allow_unkeyed_questions", False))
    verified_keys = sum(1 for q in questions if q.answer_status == "verified" and q.verified_option_number is not None)
    if verified_keys == 0 and not allow_unkeyed:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Cannot start exam: paper lacks verified answer keys and unkeyed exams are disabled.",
        )

    ordered_questions = list(questions)
    if cfg.get("randomize_questions"):
        random.shuffle(ordered_questions)

    deadline = now + timedelta(seconds=test.duration_seconds)
    attempt = Attempt(
        user_id=user.id,
        test_id=test.id,
        mode="exam",
        status="in_progress",
        started_at=now,
        deadline_at=deadline,
        correct_marks_snapshot=test.correct_marks,
        wrong_penalty_snapshot=test.wrong_penalty,
        unanswered_marks_snapshot=test.unanswered_marks,
        practice_config_json={
            "paper_id": str(test.question_paper_id) if test.question_paper_id else None,
            "paper_title": test.title,
            "total_paper_questions": len(ordered_questions),
            "selected_count": len(ordered_questions),
            "selection_mode": "random" if cfg.get("randomize_questions") else "original",
            "selected_question_ids": [str(q.id) for q in ordered_questions],
        },
    )
    session.add(attempt)
    session.flush()

    paper_id_for_assets = test.question_paper_id
    for idx, q in enumerate(ordered_questions):
        asset_paper_id = paper_id_for_assets or q.paper_id
        images_payload = [
            {
                "asset_id": ref.get("asset_id"),
                "url": f"/api/v1/exams/papers/{asset_paper_id}/assets/{ref.get('asset_id')}",
            }
            for ref in (q.source_image_refs_json or [])
            if ref.get("asset_id")
        ]
        correct_opt = q.verified_option_number if q.answer_status == "verified" else None
        snapshot = {
            "position": idx,
            "source_question_number": q.source_question_number,
            "source_question_label": q.source_question_label,
            "section_name": q.section_name,
            "subject_name": q.subject_name,
            "question_type": q.question_type,
            "difficulty": q.difficulty,
            "topic_metadata": q.topic_metadata_json,
            "question_hi": q.question_hi,
            "question_en": q.question_en,
            "explanation_hi": q.explanation_hi,
            "explanation_en": q.explanation_en,
            "language": q.language,
            "passage_text": q.passage_text,
            "answer_status": q.answer_status,
            "source_images": images_payload,
            "options": [
                {
                    "option_number": opt.option_number,
                    "option_label": opt.option_label or chr(ord("A") + opt.option_number),
                    "text_hi": opt.text_hi,
                    "text_en": opt.text_en,
                    "raw_text": opt.raw_text,
                }
                for opt in q.options
            ],
        }
        session.add(
            AttemptAnswer(
                attempt_id=attempt.id,
                question_id=q.id,
                selected_option_number=None,
                correct_option_number_snapshot=correct_opt,
                question_snapshot=snapshot,
                is_marked_for_review=False,
                is_visited=(idx == 0),
                time_spent_ms=0,
            )
        )

    session.add(
        SecurityEvent(
            user_id=user.id,
            attempt_id=attempt.id,
            event_type="exam_started",
            occurred_at=now,
            metadata_json={"duration_seconds": test.duration_seconds},
        )
    )
    session.commit()
    loaded = _get_owned_exam_attempt(session, user, str(attempt.id))
    return _serialize_active_exam_attempt(session, loaded)


@router.get("/attempts/{attempt_id}")
def get_exam_attempt(
    attempt_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempt = _get_owned_exam_attempt(session, user, attempt_id)
    _auto_expire_if_needed(session, attempt)
    return _serialize_active_exam_attempt(session, attempt)


@router.put("/attempts/{attempt_id}/answers/{question_id}")
def save_exam_answer(
    attempt_id: str,
    question_id: str,
    payload: SaveExamAnswerRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempt = _get_owned_exam_attempt(session, user, attempt_id, lock_row=True)
    if _auto_expire_if_needed(session, attempt):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Exam time has expired; your attempt was automatically submitted.",
        )
    if attempt.status != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Completed or expired exam attempts cannot be modified.",
        )

    q_uuid = _parse_uuid(question_id, "Question")
    ans = next((a for a in attempt.answers if a.question_id == q_uuid), None)
    if ans is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question does not belong to this attempt.")

    data = payload.model_dump(exclude_unset=True)
    if "selected_option_number" in data:
        if payload.selected_option_number is not None:
            valid_opts = {opt.get("option_number") for opt in (ans.question_snapshot or {}).get("options", [])}
            if valid_opts and payload.selected_option_number not in valid_opts:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="Selected option does not exist on this question.",
                )
            ans.selected_option_number = payload.selected_option_number
            ans.answered_at = datetime.now(UTC)
            ans.is_visited = True
        else:
            ans.selected_option_number = None
            ans.answered_at = None

    if "is_marked_for_review" in data and payload.is_marked_for_review is not None:
        ans.is_marked_for_review = payload.is_marked_for_review
        ans.is_visited = True
    if "is_visited" in data and payload.is_visited is not None:
        ans.is_visited = payload.is_visited

    if payload.time_spent_delta_ms > 0:
        ans.time_spent_ms = min(7_200_000, int(ans.time_spent_ms or 0) + payload.time_spent_delta_ms)
    elif "time_spent_ms" in data and payload.time_spent_ms is not None:
        ans.time_spent_ms = max(int(ans.time_spent_ms or 0), payload.time_spent_ms)

    session.commit()
    now = datetime.now(UTC)
    deadline = _as_utc(attempt.deadline_at)
    rem = max(0, int((deadline - now).total_seconds())) if deadline else 0
    return {
        "attempt_id": str(attempt.id),
        "question_id": str(ans.question_id),
        "selected_option_number": ans.selected_option_number,
        "is_marked_for_review": bool(ans.is_marked_for_review),
        "is_visited": bool(ans.is_visited),
        "time_spent_ms": ans.time_spent_ms,
        "remaining_seconds": rem,
        "saved": True,
    }


@router.post("/attempts/{attempt_id}/events")
def record_exam_integrity_event(
    attempt_id: str,
    payload: RecordIntegrityEventRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    _check_event_rate_limit(f"{user.id}:{attempt_id}", limit_per_minute=60)
    attempt = _get_owned_exam_attempt(session, user, attempt_id, lock_row=True)

    if _auto_expire_if_needed(session, attempt):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Exam time has expired; attempt already finalized.",
        )
    if attempt.status != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Attempt is already completed; integrity events cannot be appended.",
        )

    event = SecurityEvent(
        user_id=user.id,
        attempt_id=attempt.id,
        event_type=payload.event_type,
        occurred_at=datetime.now(UTC),
        metadata_json=payload.metadata or {},
    )
    session.add(event)
    session.flush()

    integrity_status = _compute_integrity_status(session, attempt)
    auto_submitted = False
    if integrity_status["breach_reason"]:
        evaluate_attempt(session, attempt, submission_reason="integrity_violation")
        auto_submitted = True

    session.commit()
    return {
        "recorded": True,
        "event_id": str(event.id),
        "event_type": event.event_type,
        "total_violations": integrity_status["total_violations"],
        "max_total_violations": integrity_status["max_total_violations"],
        "remaining_allowance": integrity_status["remaining_allowance"],
        "warning_level": integrity_status["warning_level"],
        "counts": integrity_status["counts"],
        "auto_submitted": auto_submitted,
        "attempt_status": attempt.status,
        "submission_reason": attempt.submission_reason,
        "message": integrity_status["breach_reason"]
        or (
            f"Warning: {integrity_status['remaining_allowance']} integrity allowance remaining before auto-submission."
            if payload.event_type in _INTEGRITY_VIOLATION_TYPES
            else "Event recorded."
        ),
    }


@router.post("/attempts/{attempt_id}/submit")
def submit_exam_attempt(
    attempt_id: str,
    payload: SubmitExamRequest | None = None,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempt = _get_owned_exam_attempt(session, user, attempt_id, lock_row=True)
    if attempt.status in {"submitted", "expired"}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Exam attempt has already been finalized.",
        )

    deadline = _as_utc(attempt.deadline_at)
    now = datetime.now(UTC)
    is_expired = deadline is not None and now >= deadline

    # Apply any final pending answers safely ONLY if within deadline (never mutate after expiry)
    if not is_expired and payload and payload.pending_answers:
        ans_by_qid = {a.question_id: a for a in attempt.answers}
        for item in payload.pending_answers:
            ans = ans_by_qid.get(item.question_id)
            if ans is None:
                continue
            if item.selected_option_number is not None:
                valid_opts = {opt.get("option_number") for opt in (ans.question_snapshot or {}).get("options", [])}
                if valid_opts and item.selected_option_number not in valid_opts:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                        detail="Pending answer specifies an invalid option.",
                    )
                ans.selected_option_number = item.selected_option_number
                ans.answered_at = now
            else:
                ans.selected_option_number = None
                ans.answered_at = None
            if item.is_marked_for_review is not None:
                ans.is_marked_for_review = item.is_marked_for_review
            if item.is_visited is not None:
                ans.is_visited = item.is_visited
            if item.time_spent_ms is not None:
                ans.time_spent_ms = max(int(ans.time_spent_ms or 0), item.time_spent_ms)

    reason = "time_expired" if is_expired else "manual"
    report = evaluate_attempt(session, attempt, submission_reason=reason)
    session.commit()
    return _build_full_report_response(session, attempt, report)


def _build_full_report_response(session: Session, attempt: Attempt, report: dict[str, Any]) -> dict[str, Any]:
    position_by_qid = {
        link.question_id: link.position for link in (attempt.test.question_links if attempt.test else [])
    }
    ordered_answers = sorted(
        attempt.answers,
        key=lambda a: position_by_qid.get(a.question_id, int((a.question_snapshot or {}).get("position", 0))),
    )
    integrity_info = _compute_integrity_status(session, attempt)
    question_review: list[dict[str, Any]] = []
    for idx, ans in enumerate(ordered_answers):
        snap = ans.question_snapshot or {}
        has_verified_key = ans.correct_option_number_snapshot is not None
        if not has_verified_key:
            eval_status = "unscored"
        elif ans.selected_option_number is None:
            eval_status = "unanswered"
        elif ans.is_correct is True:
            eval_status = "correct"
        else:
            eval_status = "incorrect"

        question_review.append(
            {
                "question_id": str(ans.question_id),
                "position": idx + 1,
                "source_question_number": snap.get("source_question_number"),
                "section_name": snap.get("section_name"),
                "question_hi": snap.get("question_hi"),
                "question_en": snap.get("question_en"),
                "passage_text": snap.get("passage_text"),
                "source_images": snap.get("source_images") or [],
                "options": snap.get("options") or [],
                "selected_option_number": ans.selected_option_number,
                "has_verified_key": has_verified_key,
                "answer_status": snap.get("answer_status", "verified" if has_verified_key else "no_key"),
                "correct_option_number": ans.correct_option_number_snapshot,
                "eval_status": eval_status,
                "is_correct": ans.is_correct,
                "awarded_marks": float(ans.awarded_marks) if ans.awarded_marks is not None else 0.0,
                "time_spent_ms": ans.time_spent_ms,
                "explanation_hi": snap.get("explanation_hi") if has_verified_key else None,
                "explanation_en": snap.get("explanation_en") if has_verified_key else None,
                "topic_metadata": snap.get("topic_metadata"),
            }
        )

    return {
        **report,
        "integrity": {
            **report.get("integrity", {}),
            "audit_log": integrity_info["audit_log"],
        },
        "question_review": question_review,
    }


@router.get("/attempts/{attempt_id}/report")
def get_exam_report(
    attempt_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempt = _get_owned_exam_attempt(session, user, attempt_id)
    if _auto_expire_if_needed(session, attempt):
        pass
    if attempt.status == "in_progress":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Exam report is available only after exam submission.",
        )

    report = attempt.evaluation_summary_json
    if report is None:
        report = evaluate_attempt(session, attempt, submission_reason=attempt.submission_reason or "manual")
        session.commit()
    return _build_full_report_response(session, attempt, report)


@router.get("/attempts")
def list_exam_attempts(
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempts = session.scalars(
        select(Attempt)
        .where(Attempt.user_id == user.id, Attempt.mode == "exam")
        .options(selectinload(Attempt.answers), selectinload(Attempt.test).selectinload(Test.question_links))
        .order_by(Attempt.started_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    items: list[dict[str, Any]] = []
    for att in attempts:
        _auto_expire_if_needed(session, att)
        summary = att.evaluation_summary_json or {}
        overall = summary.get("overall") or {}
        items.append(
            {
                "attempt_id": str(att.id),
                "test_id": str(att.test_id),
                "paper_id": str(att.test.question_paper_id) if att.test and att.test.question_paper_id else None,
                "exam_title": att.test.title if att.test else "Exam",
                "status": att.status,
                "submission_reason": att.submission_reason,
                "total_questions": len(att.answers),
                "score": float(att.score) if att.score is not None else None,
                "max_possible_score": overall.get("max_possible_score"),
                "percentage": overall.get("percentage"),
                "accuracy_pct": overall.get("accuracy_pct"),
                "correct_count": att.correct_count,
                "wrong_count": att.wrong_count,
                "skipped_count": att.skipped_count,
                "unscored_count": overall.get("unscored_count", 0),
                "attempt_duration_seconds": overall.get("attempt_duration_seconds"),
                "started_at": att.started_at.isoformat() if att.started_at else None,
                "submitted_at": att.submitted_at.isoformat() if att.submitted_at else None,
            }
        )
    return {"items": items}


@router.get("/dashboard/progress")
def get_student_progress_dashboard(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    """Aggregate student progress across Exam Mode & Practice Mode without conflating incompatible exams."""
    all_attempts = session.scalars(
        select(Attempt)
        .where(Attempt.user_id == user.id)
        .options(selectinload(Attempt.answers), selectinload(Attempt.test).selectinload(Test.question_links))
        .order_by(Attempt.started_at.asc())
    ).all()

    exam_completed: list[dict[str, Any]] = []
    practice_completed: list[dict[str, Any]] = []
    compatible_groups: dict[str, dict[str, Any]] = {}
    wrong_counts: dict[uuid.UUID, dict[str, Any]] = {}

    for att in all_attempts:
        if att.mode == "exam" and att.status == "in_progress":
            _auto_expire_if_needed(session, att)
        if att.status not in {"submitted", "expired"}:
            continue

        summary = att.evaluation_summary_json
        if summary is None:
            summary = evaluate_attempt(session, att, submission_reason=att.submission_reason or "manual")
            session.commit()
        overall = summary.get("overall") or {}
        time_mgmt = summary.get("time_management") or {}

        record = {
            "attempt_id": str(att.id),
            "test_id": str(att.test_id),
            "paper_id": str(att.test.question_paper_id) if att.test and att.test.question_paper_id else None,
            "title": att.test.title if att.test else "Assessment",
            "mode": att.mode,
            "status": att.status,
            "submission_reason": att.submission_reason,
            "score": float(att.score) if att.score is not None else 0.0,
            "max_possible_score": overall.get("max_possible_score"),
            "percentage": overall.get("percentage"),
            "accuracy_pct": overall.get("accuracy_pct"),
            "correct_count": att.correct_count or 0,
            "wrong_count": att.wrong_count or 0,
            "skipped_count": att.skipped_count or 0,
            "avg_time_per_question_ms": time_mgmt.get("average_time_per_attempted_ms", 0),
            "submitted_at": att.submitted_at.isoformat() if att.submitted_at else None,
        }

        if att.mode == "exam":
            exam_completed.append(record)
            compat_key = record["paper_id"] or f"test:{att.test_id}"
            grp = compatible_groups.setdefault(
                compat_key,
                {
                    "paper_id": record["paper_id"],
                    "paper_title": record["title"],
                    "attempts": [],
                },
            )
            grp["attempts"].append(record)
        else:
            practice_completed.append(record)

        for ans in att.answers:
            if ans.is_correct is False:
                snap = ans.question_snapshot or {}
                item = wrong_counts.setdefault(
                    ans.question_id,
                    {
                        "question_id": str(ans.question_id),
                        "paper_id": record["paper_id"],
                        "question_preview": (snap.get("question_hi") or snap.get("question_en") or "")[:120],
                        "topic": (snap.get("topic_metadata") or {}).get("topic")
                        if (snap.get("topic_metadata") or {}).get("review_status") == "verified"
                        else None,
                        "wrong_count": 0,
                    },
                )
                item["wrong_count"] += 1

    # Topic performance across verified topics
    tp_rows = session.execute(
        select(TopicPerformance, Topic, Subject)
        .join(Topic, Topic.id == TopicPerformance.topic_id)
        .join(Subject, Subject.id == Topic.subject_id)
        .where(TopicPerformance.user_id == user.id)
        .order_by(TopicPerformance.sample_count.desc())
    ).all()

    topic_strengths: list[dict[str, Any]] = []
    topic_weaknesses: list[dict[str, Any]] = []
    for perf, topic, subject in tp_rows:
        acc_val = float(perf.accuracy) if perf.accuracy is not None else None
        item = {
            "topic_id": str(topic.id),
            "subject": subject.name_en,
            "topic": topic.name_en,
            "sample_count": perf.sample_count,
            "correct_count": perf.correct_count,
            "accuracy_pct": acc_val,
        }
        if perf.sample_count >= MIN_RELIABLE_TOPIC_SAMPLE:
            if acc_val is not None and acc_val >= 75.0:
                topic_strengths.append(item)
            elif acc_val is not None and acc_val < 55.0:
                topic_weaknesses.append(item)

    exam_percentages = [r["percentage"] for r in exam_completed if r["percentage"] is not None]
    exam_accuracies = [r["accuracy_pct"] for r in exam_completed if r["accuracy_pct"] is not None]
    avg_pct = round(sum(exam_percentages) / len(exam_percentages), 2) if exam_percentages else None
    best_pct = round(max(exam_percentages), 2) if exam_percentages else None
    avg_acc = round(sum(exam_accuracies) / len(exam_accuracies), 2) if exam_accuracies else None

    repeatedly_incorrect = sorted(
        [w for w in wrong_counts.values() if w["wrong_count"] >= 2],
        key=lambda x: x["wrong_count"],
        reverse=True,
    )[:15]

    trend_groups = []
    for grp in compatible_groups.values():
        grp_accs = [a["accuracy_pct"] for a in grp["attempts"] if a["accuracy_pct"] is not None]
        grp_times = [a["avg_time_per_question_ms"] for a in grp["attempts"] if a["avg_time_per_question_ms"]]
        trend_groups.append(
            {
                "paper_id": grp["paper_id"],
                "paper_title": grp["paper_title"],
                "attempt_count": len(grp["attempts"]),
                "is_trend_comparable": len(grp["attempts"]) >= 2,
                "accuracy_series": [
                    {
                        "attempt_id": a["attempt_id"],
                        "submitted_at": a["submitted_at"],
                        "percentage": a["percentage"],
                        "accuracy_pct": a["accuracy_pct"],
                        "avg_time_ms": a["avg_time_per_question_ms"],
                    }
                    for a in grp["attempts"]
                ],
                "latest_accuracy_delta": round(grp_accs[-1] - grp_accs[0], 2) if len(grp_accs) >= 2 else None,
                "latest_time_delta_ms": round(grp_times[-1] - grp_times[0], 1) if len(grp_times) >= 2 else None,
            }
        )

    recommendations: list[dict[str, Any]] = []
    for weak in topic_weaknesses[:3]:
        recommendations.append(
            {
                "type": "revise_weak_topic",
                "topic": weak["topic"],
                "title": f"Strengthen {weak['topic']}",
                "reason": (
                    f"Across {weak['sample_count']} verified {weak['topic']} questions, accuracy is "
                    f"{weak['accuracy_pct']}% ({weak['correct_count']}/{weak['sample_count']})."
                ),
            }
        )
    if repeatedly_incorrect:
        recommendations.append(
            {
                "type": "practice_repeated_incorrect",
                "topic": None,
                "title": "Drill Repeatedly Incorrect Questions",
                "reason": f"{len(repeatedly_incorrect)} question(s) have been answered incorrectly 2 or more times.",
            }
        )

    cross_paper_note = None
    if len(compatible_groups) > 1:
        cross_paper_note = (
            "Score and time trends are grouped strictly per source paper because different exams vary in "
            "difficulty, question count, and marking rules."
        )

    return {
        "exam_summary": {
            "total_completed_exams": len(exam_completed),
            "average_percentage": avg_pct,
            "best_percentage": best_pct,
            "average_accuracy_pct": avg_acc,
            "recent_exams": list(reversed(exam_completed[-10:])),
        },
        "practice_summary": {
            "total_completed_practice_sessions": len(practice_completed),
            "recent_practice_sessions": list(reversed(practice_completed[-10:])),
        },
        "compatible_trend_groups": trend_groups,
        "cross_paper_comparison_note": cross_paper_note,
        "topic_strengths": topic_strengths,
        "topic_weaknesses": topic_weaknesses,
        "repeatedly_incorrect_questions": repeatedly_incorrect,
        "recommendations": recommendations,
    }


@router.get("/papers/{document_id}/assets/{asset_id}")
def get_exam_paper_asset(
    document_id: str,
    asset_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    from prepdesk.api.v1.documents import read_paper_asset_bytes

    paper = _get_accessible_paper(session, user, document_id)
    return read_paper_asset_bytes(paper, asset_id)
