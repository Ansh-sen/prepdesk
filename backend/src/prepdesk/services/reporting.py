from collections import defaultdict
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from prepdesk.models.activity import SecurityEvent, TopicPerformance
from prepdesk.models.assessment import Attempt
from prepdesk.models.catalog import Topic

MIN_RELIABLE_TOPIC_SAMPLE = 3
RELIABLE_TOPIC_CONFIDENCE = 0.72


def _classify_snapshot_reliability(snapshot: dict[str, Any]) -> tuple[str, dict[str, Any] | None]:
    """Return ('verified' | 'auto_reliable' | 'uncertain' | 'unclassified', parsed_topic_or_None).

    Using attempt-time question snapshots ensures completed historical reports remain immutable
    even if source paper topic labels are edited later.
    """
    meta = snapshot.get("topic_metadata")
    if not isinstance(meta, dict):
        return "unclassified", None

    status = str(meta.get("review_status") or "unclassified")
    topic_name = meta.get("topic")
    if status in {"unclassified", "rejected"} or not topic_name:
        return "unclassified", None

    parsed = {
        "subject": meta.get("subject") or snapshot.get("subject_name") or "General",
        "topic": str(topic_name),
        "subtopic": meta.get("subtopic"),
        "confidence": float(meta.get("confidence") or 0.0),
        "topic_code": meta.get("topic_code"),
        "subject_code": meta.get("subject_code"),
        "is_verified": status == "verified",
    }

    if status == "verified":
        return "verified", parsed

    src = str(meta.get("classification_source") or "")
    if (
        status == "needs_review"
        and parsed["confidence"] >= RELIABLE_TOPIC_CONFIDENCE
        and "_ambiguous" not in src
        and src not in {"insufficient_text", "corrupted_legacy_text", "paper_title_fallback"}
    ):
        return "auto_reliable", parsed

    return "uncertain", None


def _question_complexity_factor(snap: dict[str, Any]) -> tuple[float, str]:
    q_type = str(snap.get("question_type") or "mcq")
    has_passage = bool(snap.get("passage_text"))
    stem_len = len(str(snap.get("question_hi") or snap.get("question_en") or ""))
    if has_passage or q_type in {"passage_mcq", "assertion_reason"}:
        return 1.6, "comprehension / assertion-reason"
    if stem_len >= 220:
        return 1.35, "long stem"
    return 1.0, "standard mcq"


def build_and_store_exam_report(
    session: Session,
    attempt: Attempt,
    eval_meta: dict[str, Any],
    *,
    q_max_marks_by_qid: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Generate personalized topic-wise report, strengths/weaknesses, time metrics, and recommendations."""
    position_by_qid = {
        link.question_id: link.position for link in (attempt.test.question_links if attempt.test else [])
    }
    ordered_answers = sorted(
        attempt.answers,
        key=lambda a: position_by_qid.get(a.question_id, int((a.question_snapshot or {}).get("position", 0))),
    )

    topic_buckets: dict[tuple[str, str], dict[str, Any]] = {}
    verified_topic_count = 0
    auto_reliable_count = 0
    excluded_uncertain_count = 0
    unclassified_count = 0

    timed_questions: list[dict[str, Any]] = []
    total_tracked_time_ms = 0

    for idx, ans in enumerate(ordered_answers):
        snap = ans.question_snapshot or {}
        rel_kind, reliable = _classify_snapshot_reliability(snap)
        time_ms = max(0, int(ans.time_spent_ms or 0))
        total_tracked_time_ms += time_ms
        complexity_factor, complexity_label = _question_complexity_factor(snap)

        if rel_kind == "verified":
            verified_topic_count += 1
        elif rel_kind == "auto_reliable":
            auto_reliable_count += 1
        elif rel_kind == "uncertain":
            excluded_uncertain_count += 1
        else:
            unclassified_count += 1

        if reliable is not None:
            key = (reliable["subject"], reliable["topic"])
            bucket = topic_buckets.setdefault(
                key,
                {
                    "subject": reliable["subject"],
                    "topic": reliable["topic"],
                    "subtopic": reliable["subtopic"],
                    "total_questions": 0,
                    "scored_questions": 0,
                    "attempted": 0,
                    "scored_attempted": 0,
                    "correct": 0,
                    "incorrect": 0,
                    "unanswered": 0,
                    "unscored": 0,
                    "verified_topic_count": 0,
                    "auto_classified_count": 0,
                    "marks_earned": 0.0,
                    "max_possible_marks": 0.0,
                    "time_spent_ms": 0,
                },
            )
            bucket["total_questions"] += 1
            if reliable["is_verified"]:
                bucket["verified_topic_count"] += 1
            else:
                bucket["auto_classified_count"] += 1
            bucket["time_spent_ms"] += time_ms
            has_key = ans.correct_option_number_snapshot is not None
            q_max = (
                float(q_max_marks_by_qid[str(ans.question_id)])
                if q_max_marks_by_qid and str(ans.question_id) in q_max_marks_by_qid
                else (float(attempt.correct_marks_snapshot) if has_key else 0.0)
            )
            if not has_key:
                bucket["unscored"] += 1
                if ans.selected_option_number is not None:
                    bucket["attempted"] += 1
            else:
                bucket["scored_questions"] += 1
                bucket["max_possible_marks"] = round(bucket["max_possible_marks"] + q_max, 2)
                if ans.selected_option_number is None:
                    bucket["unanswered"] += 1
                    if ans.awarded_marks is not None:
                        bucket["marks_earned"] = round(bucket["marks_earned"] + float(ans.awarded_marks), 2)
                else:
                    bucket["attempted"] += 1
                    bucket["scored_attempted"] += 1
                    if ans.is_correct is True:
                        bucket["correct"] += 1
                    elif ans.is_correct is False:
                        bucket["incorrect"] += 1
                    if ans.awarded_marks is not None:
                        bucket["marks_earned"] = round(bucket["marks_earned"] + float(ans.awarded_marks), 2)

        timed_questions.append(
            {
                "question_id": str(ans.question_id),
                "position": idx + 1,
                "source_question_number": snap.get("source_question_number"),
                "topic": reliable["topic"] if reliable else None,
                "question_preview": (snap.get("question_hi") or snap.get("question_en") or "")[:90],
                "time_spent_ms": time_ms,
                "normalized_time_ms": round(time_ms / complexity_factor, 1),
                "complexity": complexity_label,
                "is_correct": ans.is_correct,
                "selected_option_number": ans.selected_option_number,
                "has_verified_key": ans.correct_option_number_snapshot is not None,
            }
        )

    topic_breakdown: list[dict[str, Any]] = []
    strengths: list[dict[str, Any]] = []
    weaknesses: list[dict[str, Any]] = []
    insufficient_sample_topics: list[dict[str, Any]] = []
    high_unanswered_topics: list[dict[str, Any]] = []
    high_time_topics: list[dict[str, Any]] = []

    nonzero_times = [q["time_spent_ms"] for q in timed_questions if q["time_spent_ms"] > 0]
    avg_q_time_ms = round(sum(nonzero_times) / len(nonzero_times), 1) if nonzero_times else 0.0

    for bucket in sorted(topic_buckets.values(), key=lambda b: (b["subject"], b["topic"])):
        denom = bucket["scored_attempted"]
        acc = round((bucket["correct"] / denom) * 100, 1) if denom > 0 else None
        avg_t = round(bucket["time_spent_ms"] / bucket["total_questions"], 1) if bucket["total_questions"] > 0 else 0.0
        share_pct = (
            round((bucket["time_spent_ms"] / total_tracked_time_ms) * 100, 1)
            if total_tracked_time_ms > 0
            else 0.0
        )
        accuracy_label = f"{acc}%" if denom > 0 else "Insufficient scored questions"
        entry = {
            **bucket,
            "accuracy_pct": acc,
            "accuracy_label": accuracy_label,
            "avg_time_ms": avg_t,
            "time_share_pct": share_pct,
        }
        topic_breakdown.append(entry)

        if bucket["total_questions"] >= MIN_RELIABLE_TOPIC_SAMPLE and (bucket["unanswered"] / bucket["total_questions"]) >= 0.4:
            high_unanswered_topics.append(entry)

        if bucket["total_questions"] >= 2 and avg_q_time_ms > 0 and avg_t > avg_q_time_ms * 1.35:
            high_time_topics.append(entry)

        if denom < MIN_RELIABLE_TOPIC_SAMPLE:
            insufficient_sample_topics.append(
                {
                    "topic": bucket["topic"],
                    "subject": bucket["subject"],
                    "scored_attempted": denom,
                    "accuracy_pct": acc,
                    "reason": (
                        f"Only {denom} scored attempted question(s); minimum {MIN_RELIABLE_TOPIC_SAMPLE} "
                        "required before labeling as strength or weakness."
                    ),
                }
            )
            continue

        if acc is not None and acc >= 75.0:
            strengths.append(
                {
                    "topic": bucket["topic"],
                    "subject": bucket["subject"],
                    "scored_attempted": denom,
                    "correct": bucket["correct"],
                    "accuracy_pct": acc,
                }
            )
        else:
            reasons: list[str] = []
            if acc is not None and acc < 50.0:
                reasons.append("low_accuracy")
            if bucket["incorrect"] >= 2:
                reasons.append("repeated_mistakes")
            if avg_q_time_ms > 0 and avg_t > avg_q_time_ms * 1.3 and (acc is None or acc < 65.0):
                reasons.append("excessive_time")
            if bucket["total_questions"] >= 3 and (bucket["unanswered"] / bucket["total_questions"]) >= 0.4:
                reasons.append("high_unanswered")
            if reasons or (acc is not None and acc < 65.0):
                weaknesses.append(
                    {
                        "topic": bucket["topic"],
                        "subject": bucket["subject"],
                        "scored_attempted": denom,
                        "correct": bucket["correct"],
                        "incorrect": bucket["incorrect"],
                        "unanswered": bucket["unanswered"],
                        "accuracy_pct": acc,
                        "avg_time_ms": avg_t,
                        "reasons": reasons or ["below_target_accuracy"],
                    }
                )

    attempted_timed = [q for q in timed_questions if q["time_spent_ms"] > 0]
    fastest_questions = sorted(attempted_timed, key=lambda q: q["time_spent_ms"])[:5]
    slowest_questions = sorted(attempted_timed, key=lambda q: q["normalized_time_ms"], reverse=True)[:5]
    wasted_time_questions = [
        q
        for q in sorted(attempted_timed, key=lambda q: q["time_spent_ms"], reverse=True)
        if q["is_correct"] is False and (avg_q_time_ms == 0 or q["time_spent_ms"] >= avg_q_time_ms)
    ][:5]

    time_management = {
        "total_tracked_time_ms": total_tracked_time_ms,
        "average_time_per_attempted_ms": avg_q_time_ms,
        "fastest_questions": fastest_questions,
        "slowest_questions": slowest_questions,
        "wasted_time_incorrect_questions": wasted_time_questions,
        "topic_time_distribution": [
            {
                "topic": b["topic"],
                "subject": b["subject"],
                "time_spent_ms": b["time_spent_ms"],
                "avg_time_ms": b["avg_time_ms"],
                "time_share_pct": b["time_share_pct"],
            }
            for b in topic_breakdown
        ],
    }

    recommendations: list[dict[str, Any]] = []
    paper_id = str(attempt.test.question_paper_id) if attempt.test and attempt.test.question_paper_id else None

    for weak in sorted(weaknesses, key=lambda w: w["accuracy_pct"] if w["accuracy_pct"] is not None else 100.0)[:3]:
        recommendations.append(
            {
                "type": "revise_weak_topic",
                "topic": weak["topic"],
                "subject": weak["subject"],
                "title": f"Revise {weak['topic']}",
                "reason": (
                    f"Accuracy in {weak['topic']} was {weak['accuracy_pct']}% "
                    f"({weak['correct']}/{weak['scored_attempted']} scored attempts; "
                    f"{weak['incorrect']} incorrect, {weak['unanswered']} unanswered)."
                ),
                "action_label": "Practice Topic Drill",
                "paper_id": paper_id,
                "recommended_question_count": min(25, max(10, weak["scored_attempted"] * 2)),
            }
        )

    for skipped_t in high_unanswered_topics[:2]:
        if any(r["topic"] == skipped_t["topic"] for r in recommendations):
            continue
        recommendations.append(
            {
                "type": "revise_high_unanswered",
                "topic": skipped_t["topic"],
                "subject": skipped_t["subject"],
                "title": f"Cover Unattempted Questions in {skipped_t['topic']}",
                "reason": (
                    f"{skipped_t['unanswered']} out of {skipped_t['total_questions']} question(s) in "
                    f"{skipped_t['topic']} were left unanswered."
                ),
                "action_label": "Study & Practice Topic",
                "paper_id": paper_id,
                "recommended_question_count": skipped_t["total_questions"],
            }
        )

    for slow_t in high_time_topics[:2]:
        if slow_t["accuracy_pct"] is not None and slow_t["accuracy_pct"] < 75.0:
            recommendations.append(
                {
                    "type": "improve_topic_time_allocation",
                    "topic": slow_t["topic"],
                    "subject": slow_t["subject"],
                    "title": f"Speed Drill for {slow_t['topic']}",
                    "reason": (
                        f"Average time spent in {slow_t['topic']} was {round(slow_t['avg_time_ms'] / 1000, 1)}s/Q vs "
                        f"overall attempted average {round(avg_q_time_ms / 1000, 1)}s/Q."
                    ),
                    "action_label": "Timed Practice",
                    "paper_id": paper_id,
                    "recommended_question_count": slow_t["total_questions"],
                }
            )

    if eval_meta["incorrect_count"] > 0:
        recommendations.append(
            {
                "type": "practice_incorrect",
                "topic": None,
                "subject": None,
                "title": "Re-practice Previously Incorrect Questions",
                "reason": f"You answered {eval_meta['incorrect_count']} question(s) incorrectly in this attempt.",
                "action_label": "Retry Incorrect in Practice Mode",
                "paper_id": paper_id,
                "recommended_question_count": eval_meta["incorrect_count"],
            }
        )

    if wasted_time_questions:
        top_wasted = wasted_time_questions[0]
        recommendations.append(
            {
                "type": "time_allocation",
                "topic": top_wasted["topic"],
                "subject": None,
                "title": "Improve Time Allocation on Difficult Items",
                "reason": (
                    f"{len(wasted_time_questions)} incorrect answer(s) consumed above-average time "
                    f"(highest: {round(top_wasted['time_spent_ms'] / 1000, 1)}s on Q{top_wasted['source_question_number'] or top_wasted['position']})."
                ),
                "action_label": "Review Timed Questions",
                "paper_id": paper_id,
                "recommended_question_count": None,
            }
        )

    if not recommendations and eval_meta["correct_count"] > 0:
        recommendations.append(
            {
                "type": "retest_after_revision",
                "topic": strengths[0]["topic"] if strengths else None,
                "subject": strengths[0]["subject"] if strengths else None,
                "title": "Maintain Accuracy & Attempt Next Timed Set",
                "reason": (
                    f"Achieved {eval_meta['accuracy_pct']}% accuracy across "
                    f"{eval_meta['accuracy_denominator']} scored answers."
                ),
                "action_label": "Open Exam Mode",
                "paper_id": paper_id,
                "recommended_question_count": None,
            }
        )

    sec_events = session.scalars(
        select(SecurityEvent)
        .where(SecurityEvent.attempt_id == attempt.id)
        .order_by(SecurityEvent.occurred_at.asc())
    ).all()
    event_counts: dict[str, int] = defaultdict(int)
    for ev in sec_events:
        event_counts[ev.event_type] += 1

    exam_cfg = (attempt.test.exam_mode_config_json if attempt.test else None) or {}
    total_q = len(ordered_answers)
    reliable_total = verified_topic_count + auto_reliable_count
    classified_total = reliable_total + excluded_uncertain_count

    note_parts: list[str] = []
    if unclassified_count > 0 or excluded_uncertain_count > 0:
        note_parts.append(
            f"Topic breakdown covers {reliable_total} of {total_q} question(s) "
            f"({verified_topic_count} verified, {auto_reliable_count} reliable auto-classified). "
            f"{excluded_uncertain_count} low-confidence/ambiguous and {unclassified_count} unclassified question(s) "
            "were excluded to prevent inaccurate topic metrics."
        )
    elif auto_reliable_count > 0 and verified_topic_count < reliable_total:
        note_parts.append(
            f"{verified_topic_count} question(s) carry confirmed/teacher-verified topics and "
            f"{auto_reliable_count} rely on high-confidence rule classifications pending review."
        )

    report = {
        "attempt_id": str(attempt.id),
        "test_id": str(attempt.test_id),
        "paper_id": paper_id,
        "exam_title": attempt.test.title if attempt.test else "Exam",
        "mode": attempt.mode,
        "status": attempt.status,
        "started_at": attempt.started_at.isoformat() if attempt.started_at else None,
        "submitted_at": attempt.submitted_at.isoformat() if attempt.submitted_at else None,
        "overall": eval_meta,
        "topic_breakdown": topic_breakdown,
        "strengths": strengths,
        "weaknesses": weaknesses,
        "insufficient_sample_topics": insufficient_sample_topics,
        "topic_coverage": {
            "total_questions": total_q,
            "classified_questions": classified_total,
            "verified_topic_questions": verified_topic_count,
            "auto_reliable_questions": auto_reliable_count,
            "unverified_topic_count": excluded_uncertain_count,
            "unclassified_count": unclassified_count,
            "reliable_questions_count": reliable_total,
            "min_sample_threshold": MIN_RELIABLE_TOPIC_SAMPLE,
            "topic_snapshot_policy": "attempt_snapshot",
            "limitation_note": " ".join(note_parts) if note_parts else None,
        },
        "time_management": time_management,
        "recommendations": recommendations,
        "integrity": {
            "total_events": len(sec_events),
            "event_counts": dict(event_counts),
            "policy_applied": exam_cfg.get("integrity_policy") or {},
        },
    }
    attempt.evaluation_summary_json = report
    return report


def sync_topic_performance_from_attempt(session: Session, attempt: Attempt) -> None:
    """Update persistent user TopicPerformance rows strictly from teacher/manually verified topics."""
    if attempt.status not in {"submitted", "expired"}:
        return

    topic_deltas: dict[tuple[str, str], tuple[int, int]] = defaultdict(lambda: (0, 0))
    for ans in attempt.answers:
        snap = ans.question_snapshot or {}
        rel_kind, reliable = _classify_snapshot_reliability(snap)
        if rel_kind != "verified" or not reliable or ans.correct_option_number_snapshot is None or ans.selected_option_number is None:
            continue
        t_code = str(reliable.get("topic_code") or reliable["topic"]).lower().replace(" ", "_")[:60]
        s_code = str(reliable.get("subject_code") or reliable["subject"]).lower().replace(" ", "_")[:60]
        tot, corr = topic_deltas[(s_code, t_code)]
        topic_deltas[(s_code, t_code)] = (tot + 1, corr + (1 if ans.is_correct is True else 0))

    for (_subj_code, t_code), (tot_delta, corr_delta) in topic_deltas.items():
        if tot_delta <= 0:
            continue
        topic = session.scalar(select(Topic).where(Topic.code == t_code).limit(1))
        if topic is None:
            continue
        perf = session.scalar(
            select(TopicPerformance).where(
                TopicPerformance.user_id == attempt.user_id,
                TopicPerformance.topic_id == topic.id,
            )
        )
        if perf is None:
            acc = Decimal(str(round((corr_delta / tot_delta) * 100, 2)))
            session.add(
                TopicPerformance(
                    user_id=attempt.user_id,
                    topic_id=topic.id,
                    sample_count=tot_delta,
                    correct_count=corr_delta,
                    accuracy=acc,
                    is_weak=(tot_delta >= MIN_RELIABLE_TOPIC_SAMPLE and float(acc) < 55.0),
                )
            )
        else:
            perf.sample_count += tot_delta
            perf.correct_count += corr_delta
            acc = Decimal(str(round((perf.correct_count / perf.sample_count) * 100, 2)))
            perf.accuracy = acc
            perf.is_weak = perf.sample_count >= MIN_RELIABLE_TOPIC_SAMPLE and float(acc) < 55.0
