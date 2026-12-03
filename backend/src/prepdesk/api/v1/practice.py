import random
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from prepdesk.api.v1.documents import read_paper_asset_bytes
from prepdesk.api.v1.schemas import SavePracticeAnswerRequest, StartPracticeSessionRequest
from prepdesk.core.security import get_current_user
from prepdesk.db.session import get_db_session
from prepdesk.models.assessment import Attempt, AttemptAnswer, Test, TestQuestion
from prepdesk.models.content import Question, QuestionPaper
from prepdesk.models.identity import RoleAssignment, User
from prepdesk.services.evaluation import evaluate_attempt

router = APIRouter(prefix="/practice", tags=["practice"])


def _parse_uuid(raw: str, label: str = "Resource") -> uuid.UUID:
    try:
        return uuid.UUID(raw)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found.") from error


def _get_accessible_paper(session: Session, user: User, document_id: str) -> QuestionPaper:
    paper_id = _parse_uuid(document_id, "Paper")
    paper = session.get(QuestionPaper, paper_id)
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")

    if paper.owner_user_id == user.id:
        return paper

    if paper.institution_id is not None:
        membership = session.scalar(
            select(RoleAssignment).where(
                RoleAssignment.user_id == user.id,
                RoleAssignment.institution_id == paper.institution_id,
                RoleAssignment.is_active.is_(True),
            )
        )
        if membership is not None:
            return paper

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")


def _has_playable_stem(q: Question) -> bool:
    return bool(
        (q.question_hi or "").strip()
        or (q.question_en or "").strip()
        or q.source_image_refs_json
    )


def _get_eligible_questions(
    session: Session,
    paper: QuestionPaper,
    *,
    include_unverified: bool = False,
) -> list[Question]:
    all_questions = session.scalars(
        select(Question)
        .where(Question.paper_id == paper.id)
        .options(selectinload(Question.options))
        .order_by(Question.order_index.asc(), Question.page_start.asc())
    ).all()
    if paper.status in {"published", "verified", "ready"}:
        return [q for q in all_questions if len(q.options) >= 2]
    playable = [q for q in all_questions if len(q.options) >= 2 and _has_playable_stem(q)]
    if include_unverified:
        return playable
    verified = [q for q in playable if q.verification_status in {"verified", "published"}]
    if verified:
        return verified
    return playable


def _compute_user_history(
    session: Session, user_id: uuid.UUID, paper_id: uuid.UUID
) -> tuple[set[uuid.UUID], set[uuid.UUID], bool]:
    rows = session.execute(
        select(AttemptAnswer.question_id, AttemptAnswer.is_correct, AttemptAnswer.selected_option_number)
        .join(Attempt, Attempt.id == AttemptAnswer.attempt_id)
        .join(Test, Test.id == Attempt.test_id)
        .where(
            Attempt.user_id == user_id,
            Test.question_paper_id == paper_id,
        )
        .order_by(Attempt.started_at.asc(), AttemptAnswer.answered_at.asc())
    ).all()

    attempted_ids: set[uuid.UUID] = set()
    latest_outcome: dict[uuid.UUID, bool | None] = {}
    for q_id, is_correct, selected_option in rows:
        if selected_option is not None:
            attempted_ids.add(q_id)
            latest_outcome[q_id] = is_correct

    incorrect_ids = {qid for qid, outcome in latest_outcome.items() if outcome is False}
    return attempted_ids, incorrect_ids, len(attempted_ids) > 0


@router.get("/papers/{document_id}/eligibility")
def get_practice_eligibility(
    document_id: str,
    include_unverified: bool = Query(default=False),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_accessible_paper(session, user, document_id)
    all_questions_count = (
        session.query(Question).filter(Question.paper_id == paper.id).count()
    )
    eligible = _get_eligible_questions(session, paper, include_unverified=include_unverified)
    playable_all = _get_eligible_questions(session, paper, include_unverified=True)
    attempted_ids, incorrect_ids, has_history = _compute_user_history(session, user.id, paper.id)
    unattempted_count = sum(1 for q in eligible if q.id not in attempted_ids)
    incorrect_count = sum(1 for q in eligible if q.id in incorrect_ids)
    verified_answers_count = sum(1 for q in eligible if q.answer_status == "verified" and q.verified_option_number is not None)

    is_eligible = len(eligible) > 0 and paper.status not in {"uploaded", "processing", "failed", "archived"}
    return {
        "paper_id": str(paper.id),
        "title": paper.title,
        "paper_status": paper.status,
        "is_eligible": is_eligible,
        "total_paper_questions": all_questions_count,
        "total_playable_questions": len(playable_all),
        "available_questions": len(eligible),
        "using_unverified_questions": any(q.verification_status not in {"verified", "published"} for q in eligible),
        "verified_answers_count": verified_answers_count,
        "has_attempt_history": has_history,
        "unattempted_count": unattempted_count,
        "incorrect_count": incorrect_count,
    }


@router.post("/papers/{document_id}/sessions", status_code=status.HTTP_201_CREATED)
def start_practice_session(
    document_id: str,
    payload: StartPracticeSessionRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_accessible_paper(session, user, document_id)
    if paper.status in {"uploaded", "processing", "failed", "archived"}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Document processing or review must finish before practicing.",
        )

    eligible = _get_eligible_questions(session, paper, include_unverified=payload.include_unverified)
    if not eligible:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="No verified or practice-ready questions are available on this paper yet.",
        )

    total_paper_questions = session.query(Question).filter(Question.paper_id == paper.id).count()
    attempted_ids, incorrect_ids, has_history = _compute_user_history(session, user.id, paper.id)

    mode = payload.selection_mode
    if mode == "unattempted":
        pool = [q for q in eligible if q.id not in attempted_ids]
        if not pool:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="All available questions on this paper have already been attempted.",
            )
    elif mode == "incorrect":
        if not has_history:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="No prior practice attempt history exists for previously incorrect questions.",
            )
        pool = [q for q in eligible if q.id in incorrect_ids]
        if not pool:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="No previously incorrect questions remain for this paper.",
            )
    else:
        pool = list(eligible)

    requested_count = payload.question_count if payload.question_count is not None else len(pool)
    if requested_count < 1 or requested_count > len(pool):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Requested question_count ({requested_count}) must be between 1 and {len(pool)}.",
        )

    if mode == "random":
        selected = random.sample(pool, requested_count)
    else:
        selected = pool[:requested_count]

    scheme = paper.marking_scheme_json or {}
    correct_marks = Decimal(str(scheme.get("correct_marks") or "1"))
    wrong_penalty = Decimal(str(scheme.get("wrong_penalty") or "0"))
    unanswered_marks = Decimal("0")

    test = Test(
        owner_user_id=user.id if paper.owner_user_id else None,
        institution_id=paper.institution_id,
        created_by_user_id=user.id,
        question_paper_id=paper.id,
        title=f"{paper.title[:170]} ({len(selected)} Qs)",
        correct_marks=correct_marks,
        wrong_penalty=wrong_penalty,
        unanswered_marks=unanswered_marks,
    )
    session.add(test)
    session.flush()

    for idx, q in enumerate(selected):
        session.add(TestQuestion(test_id=test.id, question_id=q.id, position=idx))

    attempt = Attempt(
        user_id=user.id,
        test_id=test.id,
        mode="practice",
        status="in_progress",
        correct_marks_snapshot=correct_marks,
        wrong_penalty_snapshot=wrong_penalty,
        unanswered_marks_snapshot=unanswered_marks,
        practice_config_json={
            "paper_id": str(paper.id),
            "paper_title": paper.title,
            "total_paper_questions": total_paper_questions,
            "available_questions": len(eligible),
            "pool_size": len(pool),
            "requested_count": requested_count,
            "selected_count": len(selected),
            "selection_mode": mode,
            "selected_question_ids": [str(q.id) for q in selected],
        },
    )
    session.add(attempt)
    session.flush()

    for idx, q in enumerate(selected):
        images_payload = [
            {
                "asset_id": ref.get("asset_id"),
                "url": f"/api/v1/practice/papers/{paper.id}/assets/{ref.get('asset_id')}",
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
                time_spent_ms=0,
            )
        )

    session.commit()
    return _serialize_attempt_detail(session, attempt, reveal_answers=False)


def _get_owned_attempt(session: Session, user: User, session_id: str) -> Attempt:
    attempt_id = _parse_uuid(session_id, "Practice session")
    attempt = session.scalar(
        select(Attempt)
        .where(Attempt.id == attempt_id, Attempt.user_id == user.id)
        .options(selectinload(Attempt.answers), selectinload(Attempt.test).selectinload(Test.question_links))
    )
    if attempt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Practice session not found.")
    return attempt


def _serialize_attempt_detail(session: Session, attempt: Attempt, *, reveal_answers: bool | None = None) -> dict:
    is_submitted = attempt.status == "submitted"
    should_reveal = is_submitted if reveal_answers is None else reveal_answers

    position_by_qid = {link.question_id: link.position for link in (attempt.test.question_links if attempt.test else [])}
    ordered_answers = sorted(
        attempt.answers,
        key=lambda a: position_by_qid.get(a.question_id, int((a.question_snapshot or {}).get("position", 0))),
    )
    config = attempt.practice_config_json or {}
    unscored_count = sum(1 for a in ordered_answers if a.correct_option_number_snapshot is None)
    answered_count = sum(1 for a in ordered_answers if a.selected_option_number is not None)

    items: list[dict] = []
    for idx, ans in enumerate(ordered_answers):
        snap = ans.question_snapshot or {}
        has_verified_key = ans.correct_option_number_snapshot is not None
        show_key = should_reveal or ans.selected_option_number is not None
        items.append(
            {
                "question_id": str(ans.question_id),
                "position": idx,
                "source_question_number": snap.get("source_question_number"),
                "source_question_label": snap.get("source_question_label"),
                "section_name": snap.get("section_name"),
                "subject_name": snap.get("subject_name"),
                "question_hi": snap.get("question_hi"),
                "question_en": snap.get("question_en"),
                "language": snap.get("language", "unknown"),
                "passage_text": snap.get("passage_text"),
                "source_images": snap.get("source_images") or [],
                "options": snap.get("options") or [],
                "selected_option_number": ans.selected_option_number,
                "has_verified_key": has_verified_key,
                "answer_status": snap.get("answer_status", "verified" if has_verified_key else "no_key"),
                "correct_option_number": ans.correct_option_number_snapshot if show_key else None,
                "is_correct": ans.is_correct if show_key else None,
                "awarded_marks": float(ans.awarded_marks) if (show_key and ans.awarded_marks is not None) else None,
                "explanation_hi": snap.get("explanation_hi") if show_key else None,
                "explanation_en": snap.get("explanation_en") if show_key else None,
            }
        )

    return {
        "session_id": str(attempt.id),
        "paper_id": config.get("paper_id") or (str(attempt.test.question_paper_id) if attempt.test and attempt.test.question_paper_id else None),
        "paper_title": config.get("paper_title") or (attempt.test.title if attempt.test else "Practice Session"),
        "mode": attempt.mode,
        "status": attempt.status,
        "selection_mode": config.get("selection_mode", "original"),
        "requested_count": config.get("requested_count", len(ordered_answers)),
        "selected_count": len(ordered_answers),
        "total_paper_questions": config.get("total_paper_questions", len(ordered_answers)),
        "selected_question_ids": config.get("selected_question_ids") or [str(a.question_id) for a in ordered_answers],
        "answered_count": answered_count,
        "unscored_count": unscored_count,
        "correct_count": attempt.correct_count,
        "wrong_count": attempt.wrong_count,
        "skipped_count": attempt.skipped_count,
        "score": float(attempt.score) if attempt.score is not None else None,
        "correct_marks": float(attempt.correct_marks_snapshot),
        "wrong_penalty": float(attempt.wrong_penalty_snapshot),
        "started_at": attempt.started_at,
        "submitted_at": attempt.submitted_at,
        "questions": items,
    }


@router.get("/sessions")
def list_practice_sessions(
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempts = session.scalars(
        select(Attempt)
        .where(Attempt.user_id == user.id, Attempt.mode == "practice")
        .options(selectinload(Attempt.answers), selectinload(Attempt.test))
        .order_by(Attempt.started_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    items: list[dict] = []
    total_correct = 0
    total_wrong = 0
    for att in attempts:
        cfg = att.practice_config_json or {}
        if att.status == "submitted":
            total_correct += att.correct_count or 0
            total_wrong += att.wrong_count or 0
        items.append(
            {
                "session_id": str(att.id),
                "paper_id": cfg.get("paper_id") or (str(att.test.question_paper_id) if att.test and att.test.question_paper_id else None),
                "paper_title": cfg.get("paper_title") or (att.test.title if att.test else "Practice Session"),
                "selection_mode": cfg.get("selection_mode", "original"),
                "selected_count": cfg.get("selected_count", len(att.answers)),
                "total_paper_questions": cfg.get("total_paper_questions", len(att.answers)),
                "status": att.status,
                "correct_count": att.correct_count,
                "wrong_count": att.wrong_count,
                "skipped_count": att.skipped_count,
                "score": float(att.score) if att.score is not None else None,
                "started_at": att.started_at,
                "submitted_at": att.submitted_at,
            }
        )

    attempted_total = total_correct + total_wrong
    accuracy = round((total_correct / attempted_total) * 100, 1) if attempted_total > 0 else None
    return {
        "items": items,
        "summary": {
            "total_sessions": len(items),
            "total_correct": total_correct,
            "total_wrong": total_wrong,
            "overall_accuracy_pct": accuracy,
        },
    }


@router.get("/sessions/{session_id}")
def get_practice_session(
    session_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempt = _get_owned_attempt(session, user, session_id)
    return _serialize_attempt_detail(session, attempt)


@router.put("/sessions/{session_id}/answers/{question_id}")
def save_practice_answer(
    session_id: str,
    question_id: str,
    payload: SavePracticeAnswerRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempt = _get_owned_attempt(session, user, session_id)
    if attempt.status != "in_progress":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Practice session is already completed.",
        )

    q_uuid = _parse_uuid(question_id, "Question")
    ans = next((a for a in attempt.answers if a.question_id == q_uuid), None)
    if ans is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question is not part of this practice session.")

    if payload.selected_option_number is not None:
        valid_opts = {opt.get("option_number") for opt in (ans.question_snapshot or {}).get("options", [])}
        if valid_opts and payload.selected_option_number not in valid_opts:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Selected option does not exist on this question.",
            )

    ans.selected_option_number = payload.selected_option_number
    ans.time_spent_ms = payload.time_spent_ms
    ans.answered_at = datetime.now(UTC) if payload.selected_option_number is not None else None

    if payload.selected_option_number is None or ans.correct_option_number_snapshot is None:
        ans.is_correct = None
        ans.awarded_marks = Decimal("0")
    else:
        is_right = payload.selected_option_number == ans.correct_option_number_snapshot
        ans.is_correct = is_right
        ans.awarded_marks = attempt.correct_marks_snapshot if is_right else -attempt.wrong_penalty_snapshot

    session.commit()
    snap = ans.question_snapshot or {}
    has_verified_key = ans.correct_option_number_snapshot is not None
    return {
        "session_id": str(attempt.id),
        "question_id": str(ans.question_id),
        "selected_option_number": ans.selected_option_number,
        "has_verified_key": has_verified_key,
        "answer_status": snap.get("answer_status", "verified" if has_verified_key else "no_key"),
        "is_correct": ans.is_correct,
        "correct_option_number": ans.correct_option_number_snapshot,
        "awarded_marks": float(ans.awarded_marks) if ans.awarded_marks is not None else 0.0,
        "explanation_hi": snap.get("explanation_hi"),
        "explanation_en": snap.get("explanation_en"),
    }


@router.post("/sessions/{session_id}/submit")
def submit_practice_session(
    session_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    attempt = _get_owned_attempt(session, user, session_id)
    if attempt.status in {"submitted", "expired"}:
        return _serialize_attempt_detail(session, attempt, reveal_answers=True)

    evaluate_attempt(session, attempt, submission_reason="manual")
    session.commit()
    return _serialize_attempt_detail(session, attempt, reveal_answers=True)


@router.get("/papers/{document_id}/assets/{asset_id}")
def get_practice_paper_asset(
    document_id: str,
    asset_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    paper = _get_accessible_paper(session, user, document_id)
    return read_paper_asset_bytes(paper, asset_id)
