from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from prepdesk.models.assessment import Attempt, AttemptAnswer
from prepdesk.services.reporting import build_and_store_exam_report, sync_topic_performance_from_attempt


def _norm_section(name: str | None) -> str:
    return " ".join((name or "").strip().lower().split())


def resolve_question_marking(
    section_name: str | None,
    attempt: Attempt,
    section_marking_config: dict[str, dict[str, Any]] | None,
) -> tuple[Decimal, Decimal, Decimal]:
    """Resolve correct/wrong/unanswered marks for a question using section override or attempt defaults."""
    if section_marking_config and section_name:
        target = _norm_section(section_name)
        for sec_key, cfg in section_marking_config.items():
            if _norm_section(sec_key) == target and isinstance(cfg, dict):
                corr = Decimal(str(cfg.get("correct_marks", attempt.correct_marks_snapshot)))
                wrong = Decimal(str(cfg.get("wrong_penalty", attempt.wrong_penalty_snapshot)))
                unans = Decimal(str(cfg.get("unanswered_marks", attempt.unanswered_marks_snapshot)))
                return corr, wrong, unans
    return (
        Decimal(str(attempt.correct_marks_snapshot)),
        Decimal(str(attempt.wrong_penalty_snapshot)),
        Decimal(str(attempt.unanswered_marks_snapshot)),
    )


def evaluate_attempt(
    session: Session,
    attempt: Attempt,
    *,
    submission_reason: str = "manual",
    force_recompute: bool = False,
) -> dict[str, Any]:
    """Deterministically and idempotently evaluate a practice or exam attempt."""
    if (
        not force_recompute
        and attempt.status in {"submitted", "expired"}
        and attempt.evaluated_at is not None
        and attempt.evaluation_summary_json is not None
    ):
        return attempt.evaluation_summary_json

    now = datetime.now(UTC)
    test = attempt.test
    exam_cfg = (test.exam_mode_config_json if test else None) or {}
    section_marking = exam_cfg.get("section_marking") if isinstance(exam_cfg, dict) else None

    correct_count = 0
    wrong_count = 0
    unanswered_count = 0
    unscored_count = 0
    total_score = Decimal("0.00")
    max_possible_score = Decimal("0.00")
    q_max_marks_by_qid: dict[str, float] = {}

    for ans in attempt.answers:
        snap = ans.question_snapshot or {}
        sec_name = snap.get("section_name")
        q_corr_marks, q_wrong_pen, q_unans_marks = resolve_question_marking(sec_name, attempt, section_marking)

        has_verified_key = ans.correct_option_number_snapshot is not None
        if not has_verified_key:
            # Unverified, missing, ambiguous, or invalid answer keys remain strictly unscored
            unscored_count += 1
            ans.is_correct = None
            ans.awarded_marks = Decimal("0.00")
            q_max_marks_by_qid[str(ans.question_id)] = 0.0
            continue

        max_possible_score += q_corr_marks
        q_max_marks_by_qid[str(ans.question_id)] = float(q_corr_marks)
        if ans.selected_option_number is None:
            unanswered_count += 1
            ans.is_correct = None
            ans.awarded_marks = q_unans_marks
            total_score += q_unans_marks
        elif ans.selected_option_number == ans.correct_option_number_snapshot:
            correct_count += 1
            ans.is_correct = True
            ans.awarded_marks = q_corr_marks
            total_score += q_corr_marks
        else:
            wrong_count += 1
            ans.is_correct = False
            ans.awarded_marks = -q_wrong_pen
            total_score -= q_wrong_pen

    attempt.status = "expired" if submission_reason == "time_expired" else "submitted"
    attempt.submission_reason = submission_reason
    attempt.submitted_at = attempt.submitted_at or now
    attempt.evaluated_at = now
    attempt.correct_count = correct_count
    attempt.wrong_count = wrong_count
    attempt.skipped_count = unanswered_count
    attempt.score = total_score.quantize(Decimal("0.01"))

    started = attempt.started_at
    if started and started.tzinfo is None:
        started = started.replace(tzinfo=UTC)
    submitted = attempt.submitted_at
    if submitted and submitted.tzinfo is None:
        submitted = submitted.replace(tzinfo=UTC)
    elapsed_seconds = max(0, int((submitted - started).total_seconds())) if started and submitted else 0

    accuracy_denom = correct_count + wrong_count
    accuracy_pct = round((correct_count / accuracy_denom) * 100, 2) if accuracy_denom > 0 else None
    max_score_float = float(max_possible_score.quantize(Decimal("0.01")))
    score_float = float(attempt.score)
    percentage = round((score_float / max_score_float) * 100, 2) if max_score_float > 0 else None

    eval_meta = {
        "max_possible_score": max_score_float,
        "awarded_score": score_float,
        "percentage": percentage,
        "correct_count": correct_count,
        "incorrect_count": wrong_count,
        "unanswered_count": unanswered_count,
        "unscored_count": unscored_count,
        "accuracy_pct": accuracy_pct,
        "accuracy_denominator": accuracy_denom,
        "accuracy_definition": "correct / (correct + incorrect) across scored questions only",
        "attempt_duration_seconds": elapsed_seconds,
        "submission_reason": submission_reason,
        "evaluated_at": now.isoformat(),
        "marking_snapshot": {
            "correct_marks": float(attempt.correct_marks_snapshot),
            "wrong_penalty": float(attempt.wrong_penalty_snapshot),
            "unanswered_marks": float(attempt.unanswered_marks_snapshot),
            "section_marking": section_marking or {},
        },
    }

    report = build_and_store_exam_report(
        session,
        attempt,
        eval_meta,
        q_max_marks_by_qid=q_max_marks_by_qid,
    )
    sync_topic_performance_from_attempt(session, attempt)
    return report
