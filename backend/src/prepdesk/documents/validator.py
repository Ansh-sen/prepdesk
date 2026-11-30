from collections import Counter

from prepdesk.documents.pdf_extractor import analyze_hindi_text_quality
from prepdesk.documents.types import (
    ExtractedQuestion,
    MatchedAnswerResult,
    ValidationOutcome,
)

_REVIEW_TRIGGER_WARNINGS = {
    "missing_question_text",
    "missing_options",
    "incomplete_options",
    "duplicate_question_number",
    "missing_answer_key",
    "invalid_answer_label",
    "ambiguous_answer_match",
    "answer_option_out_of_range",
    "question_answer_count_mismatch",
    "ocr_used",
    "ocr_engine_unavailable",
    "ocr_failed",
    "ocr_low_confidence",
    "ocr_fallback_english_only",
    "suspicious_hindi_ocr",
    "suspicious_hindi_encoding",
}

BLOCKING_BULK_WARNINGS = {
    "missing_question_text",
    "missing_options",
    "incomplete_options",
    "duplicate_question_number",
    "missing_answer_key",
    "invalid_answer_label",
    "ambiguous_answer_match",
    "answer_option_out_of_range",
    "question_answer_count_mismatch",
    "ocr_engine_unavailable",
    "ocr_failed",
    "ocr_low_confidence",
    "ocr_fallback_english_only",
    "suspicious_hindi_ocr",
    "suspicious_hindi_encoding",
}


class QuestionValidator:
    """Computes explainable confidence scores, warnings, and review statuses."""

    def validate_all(
        self,
        questions: list[ExtractedQuestion],
        matches: list[MatchedAnswerResult],
        paper_warnings: list[str],
    ) -> list[ValidationOutcome]:
        number_counts = Counter(
            (q.set_code, (q.section_name or "").strip().lower(), q.source_question_number)
            for q in questions
            if q.source_question_number is not None
        )
        has_count_mismatch = "question_answer_count_mismatch" in paper_warnings

        outcomes: list[ValidationOutcome] = []
        for question, match in zip(questions, matches, strict=True):
            warnings: list[str] = list(dict.fromkeys([*question.warnings, *match.warnings]))

            q_key = (question.set_code, (question.section_name or "").strip().lower(), question.source_question_number)
            if question.source_question_number is not None and number_counts[q_key] > 1:
                if "duplicate_question_number" not in warnings:
                    warnings.append("duplicate_question_number")

            if has_count_mismatch and match.answer_source in {"missing", "ambiguous"}:
                if "question_answer_count_mismatch" not in warnings:
                    warnings.append("question_answer_count_mismatch")

            # Check for residual suspicious/corrupted Hindi text or replacement glyphs
            stem_quality = analyze_hindi_text_quality(question.question_text or "")
            option_legacy_hits = sum(analyze_hindi_text_quality(opt.text or "")["legacy_signature_hits"] for opt in question.options)
            if (stem_quality["legacy_signature_hits"] >= 1 or option_legacy_hits >= 1) and stem_quality["devanagari_chars"] < 5:
                for warn in ("suspicious_hindi_ocr", "ocr_low_confidence"):
                    if warn not in warnings:
                        warnings.append(warn)

            # Explainable heuristic confidence for question extraction
            ext_conf = 0.72 if question.ocr_used else 0.95
            if "suspicious_hindi_ocr" in warnings or "suspicious_hindi_encoding" in warnings:
                ext_conf = min(ext_conf, 0.55)
            stem_len = len((question.question_text or "").strip())
            if stem_len == 0:
                ext_conf -= 0.50 if not question.source_image_refs else 0.20
            elif stem_len < 10:
                ext_conf -= 0.15
            if "\ufffd" in (question.question_text or ""):
                ext_conf -= 0.20
                if "ocr_low_confidence" not in warnings:
                    warnings.append("ocr_low_confidence")
            ext_conf = round(max(0.05, min(0.99, ext_conf)), 3)

            # Explainable heuristic confidence for options
            if len(question.options) == 0:
                opt_conf = 0.0
            else:
                opt_conf = 0.75 if question.ocr_used else 0.95
                if len(question.options) < 4:
                    opt_conf -= 0.30
                if any(len(opt.text.strip()) == 0 or "\ufffd" in opt.text for opt in question.options):
                    opt_conf -= 0.20
                opt_conf = round(max(0.05, min(0.99, opt_conf)), 3)

            if stem_len == 0 and not question.source_image_refs and len(question.options) == 0:
                status = "failed"
            elif (
                any(w in _REVIEW_TRIGGER_WARNINGS for w in warnings)
                or ext_conf < 0.75
                or opt_conf < 0.75
                or (match.answer_match_confidence is not None and match.answer_match_confidence < 0.75)
            ):
                status = "needs_review"
            else:
                status = "pending_review"

            outcomes.append(
                ValidationOutcome(
                    verification_status=status,
                    extraction_confidence=ext_conf,
                    option_confidence=opt_conf,
                    warnings=warnings,
                )
            )

        return outcomes
