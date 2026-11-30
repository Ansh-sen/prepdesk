from collections import defaultdict

from prepdesk.documents.types import (
    ExtractedAnswerEntry,
    ExtractedQuestion,
    MatchedAnswerResult,
)


def _norm_scope(value: str | None) -> str | None:
    if not value:
        return None
    return " ".join(value.strip().lower().split())


class AnswerMatcher:
    """Matches extracted answer keys to extracted questions without guessing."""

    def match_all(
        self,
        questions: list[ExtractedQuestion],
        answer_entries: list[ExtractedAnswerEntry],
    ) -> tuple[list[MatchedAnswerResult], list[str]]:
        paper_warnings: list[str] = []

        distinct_sets = {e.set_code for e in answer_entries if e.set_code}
        if len(distinct_sets) > 1:
            paper_warnings.append("multiple_answer_key_sets")

        if answer_entries and len(answer_entries) != len(questions):
            paper_warnings.append("question_answer_count_mismatch")

        by_num: dict[int, list[ExtractedAnswerEntry]] = defaultdict(list)
        for entry in answer_entries:
            by_num[entry.question_number].append(entry)

        results: list[MatchedAnswerResult] = []
        for question in questions:
            results.append(self._match_one(question, by_num, distinct_sets))

        return results, paper_warnings

    def _match_one(
        self,
        question: ExtractedQuestion,
        by_num: dict[int, list[ExtractedAnswerEntry]],
        distinct_sets: set[str],
    ) -> MatchedAnswerResult:
        q_num = question.source_question_number
        if q_num is not None and q_num in by_num:
            candidates = by_num[q_num]
            q_set = question.set_code
            q_sec = _norm_scope(question.section_name)

            # 1. Exact set + section match
            scoped = [
                c
                for c in candidates
                if (q_set is None or c.set_code == q_set)
                and (q_sec is None or _norm_scope(c.section_name) == q_sec)
            ]
            if not scoped and q_set is not None:
                scoped = [c for c in candidates if c.set_code == q_set]
            if not scoped and q_sec is not None:
                scoped = [c for c in candidates if _norm_scope(c.section_name) == q_sec]
            if not scoped and len(distinct_sets) <= 1:
                scoped = candidates

            if len(scoped) == 0:
                return MatchedAnswerResult(
                    candidate_option_number=None,
                    candidate_answer_label=None,
                    answer_source="ambiguous" if len(candidates) > 0 else "missing",
                    answer_source_page=candidates[0].source_page if candidates else None,
                    explanation=None,
                    answer_key_confidence=candidates[0].confidence if candidates else 0.0,
                    answer_match_confidence=0.25 if candidates else 0.0,
                    warnings=["ambiguous_answer_match"] if candidates else ["missing_answer_key"],
                )

            # Check if multiple entries disagree on the option index or set
            distinct_options = {c.option_index for c in scoped}
            distinct_labels = {c.option_label.upper() for c in scoped}
            if len(distinct_options) > 1 or (len(distinct_labels) > 1 and None in distinct_options):
                return MatchedAnswerResult(
                    candidate_option_number=None,
                    candidate_answer_label=None,
                    answer_source="ambiguous",
                    answer_source_page=scoped[0].source_page,
                    explanation=None,
                    answer_key_confidence=min(c.confidence for c in scoped),
                    answer_match_confidence=0.25,
                    warnings=["ambiguous_answer_match"],
                )

            chosen = scoped[0]
            if chosen.option_index is None:
                return MatchedAnswerResult(
                    candidate_option_number=None,
                    candidate_answer_label=chosen.option_label,
                    answer_source=chosen.source_kind,
                    answer_source_page=chosen.source_page,
                    explanation=chosen.explanation,
                    answer_key_confidence=chosen.confidence,
                    answer_match_confidence=0.20,
                    warnings=["invalid_answer_label"],
                )

            if question.inline_answer_index is not None and chosen.option_index != question.inline_answer_index:
                return MatchedAnswerResult(
                    candidate_option_number=None,
                    candidate_answer_label=None,
                    answer_source="ambiguous",
                    answer_source_page=chosen.source_page,
                    explanation=chosen.explanation or question.inline_explanation,
                    answer_key_confidence=chosen.confidence,
                    answer_match_confidence=0.25,
                    warnings=["ambiguous_answer_match"],
                )

            # Determine match confidence based on specificity
            match_conf = 0.92
            warnings: list[str] = []
            if len(distinct_sets) > 1 and q_set is None:
                # Multiple sets existed in key, though all agreed on same option; still flag softly if needed
                match_conf = 0.70
            elif len(candidates) > 1 and q_sec is not None and _norm_scope(chosen.section_name) == q_sec:
                match_conf = 0.90
            elif len(candidates) > 1:
                match_conf = 0.72

            if question.options and chosen.option_index >= len(question.options):
                warnings.append("answer_option_out_of_range")
                match_conf = min(match_conf, 0.40)

            explanation = chosen.explanation or question.inline_explanation
            return MatchedAnswerResult(
                candidate_option_number=chosen.option_index,
                candidate_answer_label=chosen.option_label,
                answer_source=chosen.source_kind,
                answer_source_page=chosen.source_page,
                explanation=explanation,
                answer_key_confidence=chosen.confidence,
                answer_match_confidence=match_conf,
                warnings=warnings,
            )

        # Fallback: inline answer right beneath question
        if question.inline_answer_label is not None:
            if question.inline_answer_index is None:
                return MatchedAnswerResult(
                    candidate_option_number=None,
                    candidate_answer_label=question.inline_answer_label,
                    answer_source="inline_answer",
                    answer_source_page=question.page_end,
                    explanation=question.inline_explanation,
                    answer_key_confidence=0.30,
                    answer_match_confidence=0.20,
                    warnings=["invalid_answer_label"],
                )
            warnings = []
            match_conf = 0.85
            if question.options and question.inline_answer_index >= len(question.options):
                warnings.append("answer_option_out_of_range")
                match_conf = 0.40
            return MatchedAnswerResult(
                candidate_option_number=question.inline_answer_index,
                candidate_answer_label=question.inline_answer_label,
                answer_source="inline_answer",
                answer_source_page=question.page_end,
                explanation=question.inline_explanation,
                answer_key_confidence=0.85,
                answer_match_confidence=match_conf,
                warnings=warnings,
            )

        return MatchedAnswerResult(
            candidate_option_number=None,
            candidate_answer_label=None,
            answer_source="missing",
            answer_source_page=None,
            explanation=question.inline_explanation,
            answer_key_confidence=0.0,
            answer_match_confidence=0.0,
            warnings=["missing_answer_key"],
        )
