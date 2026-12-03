import re
import uuid
from typing import Protocol

from prepdesk.documents.pdf_extractor import detect_language, normalize_digits
from prepdesk.documents.structure_analyzer import (
    SECTION_HEADER_RE,
    SET_CODE_RE,
    find_answer_key_split_index,
    is_promotional_noise_line,
)
from prepdesk.documents.types import (
    DocumentStructure,
    ExtractedOption,
    ExtractedPage,
    ExtractedQuestion,
    TextBlock,
)

_LATIN_LABELS = "ABCDEFGHIJ"
_HINDI_LABELS = "कखगघङचछजझञ"

_QUESTION_HEADER_RE = re.compile(
    r"^\s*(?:(?:Q\.?\s*|Question\s+|प्रश्न\s*|प्र\.?\s*)?(\d{1,4})\s*([.)]|:)|(?:Q\.?\s*|Question\s+|प्रश्न\s*)(\d{1,4})\b(?=\s|$))",
    re.IGNORECASE,
)

_NAMED_QUESTION_RE = re.compile(
    r"^\s*(?:Q\.?\s*|Question\s+|प्रश्न\s*|प्र\.?\s*)(\d{1,4})\s*[.):\-–]?\s*(.*)$",
    re.IGNORECASE,
)

_PASSAGE_HEADER_RE = re.compile(
    r"^\s*(?:directions?\s*(?:\((?:Q\.?\s*)?(\d{1,4})\s*[-–toसे]+\s*(\d{1,4})\))?|passage\s*\d*|read\s+the\s+following\s+passage|comprehension|निम्नलिखित\s+गद्यांश|निर्देश\s*\(?(?:प्र\.?\s*)?(\d{1,4})\s*[-–से]+\s*(\d{1,4})\)?)",
    re.IGNORECASE,
)

_INLINE_ANSWER_PAREN_RE = re.compile(
    r"(?:^|\n)\s*(?:Ans(?:wer)?\.?|Correct\s*(?:Answer|Option)?|सही\s*उत्तर|उत्तर)\s*[,.:;\-–—=|&\s]*\(\s*([A-Ja-j1-9०-९क-ञ])\s*\)(?:\s*[,.:;\-–—=&|]+\s*(.*)|\s+(.*))?$",
    re.IGNORECASE | re.DOTALL,
)

_INLINE_ANSWER_SEP_RE = re.compile(
    r"(?:^|\n|\s)(?:Ans(?:wer)?\.?|Correct\s*(?:Answer|Option)?|सही\s*उत्तर|उत्तर)\s*[:\-–—=]+\s*\(?([A-Ja-j1-9०-९क-ञ])\)?(?=\s|$|[:\-–—=&.,|])(?:\s*[:\-–—=&|]*\s*(.*))?$",
    re.IGNORECASE | re.DOTALL,
)

_INLINE_EXPLANATION_RE = re.compile(
    r"(?:^|\n)\s*(?:Exp(?:lanation)?|Solution|Sol\.?|व्याख्या|हल)\s*[:\-–—]\s*(.+)$",
    re.IGNORECASE | re.DOTALL,
)

_OPTION_MARKER_PATTERNS = [
    # (A), (B), (C)... or (a), (b)... or (क), (ख)...
    re.compile(r"(?:^|\s)\(([A-Ja-jकखगघङचछजझञ])\)\s*"),
    # A), B), C)... or a), b)... or क), ख)...
    re.compile(r"(?:^|\s)([A-Ja-jकखगघङचछजझञ])\)\s+"),
    # A., B., C....
    re.compile(r"(?:^|\s)([A-Jकखगघङचछजझञ])\.\s+"),
    # (1), (2), (3)...
    re.compile(r"(?:^|\s)\(([1-9]|10)\)\s*"),
    # 1), 2), 3)...
    re.compile(r"(?:^|\s)([1-9]|10)\)\s+"),
    # Glued parenthesized markers from OCR / tight layouts (e.g. "Pithampur(b) देवास")
    re.compile(r"(?:^|(?<=[\s\u0900-\u097FA-Za-z0-9.,;:/?!।]))\(([A-Ja-jकखगघङचछजझञ])\)\s*"),
]

_OCR_OPT_CONFUSIONS = {
    "(४)": "(a)",
    "(७)": "(b)",
    "(०)": "(c)",
    "(१)": "(d)",
}


def _normalize_ocr_mcq_markers(text: str) -> str:
    """Repair common Tesseract hin+eng parenthesized option misreads (e.g. (c)->(०), (b)->(७))."""
    has_ascii_anchor = bool(re.search(r"(?:^|[\s\u0900-\u097FA-Za-z])\([abcd]\)", text))
    dev_marker_hits = sum(text.count(tok) for tok in _OCR_OPT_CONFUSIONS)
    if not (has_ascii_anchor or dev_marker_hits >= 2):
        return text

    out = text
    for bad, good in _OCR_OPT_CONFUSIONS.items():
        if bad == "(०)" or bad == "(७)" or bad == "(१)" or bad == "(४)":
            if has_ascii_anchor or dev_marker_hits >= 2:
                out = out.replace(bad, good)
    # Handle "(a) ... (0) ..." or "(a) ... (9) ..." in bilingual OCR options & inline answers
    if has_ascii_anchor:
        out = re.sub(r"([ \t\n]|उत्तर\s*|Ans(?:wer)?\.?\s*)\(0\)", r"\1(c)", out, flags=re.IGNORECASE)
        out = re.sub(r"([ \t\n]|उत्तर\s*|Ans(?:wer)?\.?\s*)\(9\)", r"\1(b)", out, flags=re.IGNORECASE)
    return out


def label_to_option_index(label: str) -> int | None:
    cleaned = normalize_digits(label.strip()).strip("().").strip()
    if not cleaned:
        return None
    if cleaned.isdigit():
        num = int(cleaned)
        if 1 <= num <= 10:
            return num - 1
        return None
    upper = cleaned.upper()
    if len(upper) == 1 and upper in _LATIN_LABELS:
        return _LATIN_LABELS.index(upper)
    if len(cleaned) == 1 and cleaned in _HINDI_LABELS:
        return _HINDI_LABELS.index(cleaned)
    return None


def _looks_like_question_start(body: str) -> bool:
    if not body:
        return True
    if re.search(r"[?？]|^(?:which|what|who|whom|whose|where|when|why|how|select|identify|choose|find|consider|match|arrange|read|given|if\b|let\b|assertion|statement|in\s+the|the\s+following|भारत|निम्न|दिए|कौन|क्या|किस|किसे|किसका|कहाँ|कब|क्यों|कैसे|नीचे|सही|गलत|यदि|कथन|निम्नलिखित)", body.strip(), re.IGNORECASE):
        return True
    return len(body.strip()) >= 18


def _extract_options_from_text(body: str) -> tuple[str, list[ExtractedOption]]:
    """Split question stem and labeled options while preserving order and labels."""
    norm_body = normalize_digits(body)
    best_matches: list[tuple[int, int, int, str]] = []  # (start, end, option_idx, raw_label)

    for pattern in _OPTION_MARKER_PATTERNS:
        raw_candidates: list[tuple[int, int, int, str]] = []
        for match in pattern.finditer(norm_body):
            raw_lbl = match.group(1)
            opt_idx = label_to_option_index(raw_lbl)
            if opt_idx is None:
                continue
            raw_candidates.append((match.start(), match.end(), opt_idx, raw_lbl))

        if len(raw_candidates) < 2:
            continue

        # Keep script/case families separated so Match-the-Following (A)(B)(C)(D) in stem
        # never collides with lowercase (a)(b)(c)(d) options.
        def _label_family(lbl: str) -> str:
            if lbl.isdigit():
                return "digit"
            if lbl in _HINDI_LABELS:
                return "hindi"
            return "upper" if lbl.isupper() else "lower"

        by_family: dict[str, list[tuple[int, int, int, str]]] = {}
        for item in raw_candidates:
            by_family.setdefault(_label_family(item[3]), []).append(item)

        for candidates in by_family.values():
            if len(candidates) < 2:
                continue
            # Evaluate every occurrence of option 0 ("A" / "1" / "क") and prefer the longest
            # sequential chain; break ties in favor of the LAST starting marker so phrases like
            # "Assertion (A) ... Reason (R)" in the stem do not swallow the actual options.
            for start_idx, item in enumerate(candidates):
                if item[2] != 0:
                    continue
                seq: list[tuple[int, int, int, str]] = []
                expected = 0
                for candidate in candidates[start_idx:]:
                    if candidate[2] == expected:
                        seq.append(candidate)
                        expected += 1
                if len(seq) >= 2 and len(seq) >= len(best_matches):
                    best_matches = seq

    if len(best_matches) < 2:
        return body.strip(), []

    stem = body[: best_matches[0][0]].strip()
    options: list[ExtractedOption] = []
    for idx, (_m_start, m_end, opt_idx, raw_lbl) in enumerate(best_matches):
        next_start = best_matches[idx + 1][0] if idx + 1 < len(best_matches) else len(body)
        opt_text = body[m_end:next_start].strip()
        if not opt_text:
            continue
        opt_lang = detect_language(opt_text)
        options.append(
            ExtractedOption(
                option_number=opt_idx,
                option_label=raw_lbl,
                text=opt_text,
                text_hi=opt_text if opt_lang in {"hi", "bilingual", "unknown"} else None,
                text_en=opt_text if opt_lang == "en" else None,
            )
        )
    return stem, options


def _strip_inline_answer_and_explanation(text: str) -> tuple[str, str | None, int | None, str | None]:
    """Extract optional inline answer/explanation without guessing if absent."""
    cleaned = text
    explanation: str | None = None
    ans_label: str | None = None
    ans_idx: int | None = None

    ans_match = _INLINE_ANSWER_PAREN_RE.search(cleaned) or _INLINE_ANSWER_SEP_RE.search(cleaned)
    if ans_match:
        ans_label = ans_match.group(1).strip()
        ans_idx = label_to_option_index(ans_label)
        trailing = next((g for g in ans_match.groups()[1:] if g and g.strip()), None)
        if trailing:
            exp_cleaned = re.sub(
                r"^(?:Exp(?:lanation)?|Solution|Sol\.?|व्याख्या|हल)\s*[:\-–—]?\s*",
                "",
                trailing.strip(),
                flags=re.IGNORECASE,
            ).strip()
            explanation = exp_cleaned or None
        cleaned = cleaned[: ans_match.start()].rstrip()
    else:
        exp_match = _INLINE_EXPLANATION_RE.search(cleaned)
        if exp_match:
            explanation = exp_match.group(1).strip()
            cleaned = cleaned[: exp_match.start()].rstrip()

    return cleaned, ans_label, ans_idx, explanation


def _find_y_bounds(blocks: list[TextBlock], question_label: str | None, snippet: str) -> tuple[float | None, float | None]:
    if not blocks:
        return None, None
    needle = (snippet or "").strip()[:30]
    matched_ys: list[tuple[float, float]] = []
    for blk in blocks:
        blk_text = blk.text.strip()
        if (question_label and blk_text.startswith(question_label)) or (needle and needle in blk_text):
            matched_ys.append((blk.y0, blk.y1))
    if not matched_ys:
        return None, None
    return min(y0 for y0, _ in matched_ys), max(y1 for _, y1 in matched_ys)


class QuestionExtractionStrategy(Protocol):
    name: str

    def extract(self, pages: list[ExtractedPage], structure: DocumentStructure) -> list[ExtractedQuestion]:
        ...


class GeneralExamQuestionStrategy:
    """Modular, layout-aware parser supporting Hindi, English, bilingual, passages, and multi-option MCQs."""

    name = "general_exam_v1"

    def extract(self, pages: list[ExtractedPage], structure: DocumentStructure) -> list[ExtractedQuestion]:
        if not pages:
            return []

        answer_only_pages = set(structure.answer_key_pages) - set(structure.question_region_pages)
        questions: list[ExtractedQuestion] = []

        current_section: str | None = None
        current_subject: str | None = None
        current_set: str | None = structure.paper_codes[0] if len(structure.paper_codes) == 1 else None
        active_passage_id: str | None = None
        active_passage_text: str | None = None
        active_passage_range: tuple[int, int] | None = None
        in_passage_block = False
        passage_lines: list[str] = []

        active_q: dict | None = None

        def flush_question() -> None:
            nonlocal active_q
            if active_q is None:
                return

            raw_body = "\n".join(active_q["lines"]).strip()
            if active_q.get("ocr_used"):
                raw_body = _normalize_ocr_mcq_markers(raw_body)
            cleaned_body, inline_lbl, inline_idx, inline_exp = _strip_inline_answer_and_explanation(raw_body)
            stem, options = _extract_options_from_text(cleaned_body)

            # Tesseract hin+eng occasionally reads parenthesized Latin "(c)" as Devanagari zero "(०)"
            if (
                active_q.get("ocr_used")
                and inline_lbl == "०"
                and inline_idx is None
                and len(options) >= 3
                and any((opt.option_label or "").lower() in {"a", "b", "c", "d"} for opt in options)
            ):
                inline_lbl = "c"
                inline_idx = 2

            full_for_lang = f"{stem}\n" + "\n".join(opt.text for opt in options)
            lang = detect_language(full_for_lang)

            q_type = "mcq"
            if re.search(r"\bAssertion\s*\(?A\)?|\bReason\s*\(?R\)?|कथन\s*\(?A\)?|कारण\s*\(?R\)?", stem, re.IGNORECASE):
                q_type = "assertion_reason"
            elif active_q.get("passage_text"):
                q_type = "passage_mcq"
            elif len(options) == 0:
                q_type = "unknown"

            # Recompute hi/en fields cleanly without translating or altering original text
            question_hi: str | None = stem if stem and lang in {"hi", "bilingual", "unknown"} else None
            question_en: str | None = stem if stem and lang == "en" else None
            if stem and lang == "bilingual":
                # Keep original bilingual stem preserved cleanly in question_hi (and mirror when needed)
                question_hi = stem

            page_blocks = active_q.get("blocks") or []
            y_start, y_end = _find_y_bounds(page_blocks, active_q.get("label"), stem)

            warnings: list[str] = []
            for pw in active_q.get("page_warnings") or []:
                if pw in {
                    "suspicious_hindi_ocr",
                    "suspicious_hindi_encoding",
                    "ocr_low_confidence",
                    "ocr_engine_unavailable",
                    "ocr_failed",
                    "ocr_fallback_english_only",
                } and pw not in warnings:
                    warnings.append(pw)
            if not stem:
                warnings.append("missing_question_text")
            if len(options) == 0:
                warnings.append("missing_options")
            elif len(options) < 4:
                warnings.append("incomplete_options")
            if active_q.get("ocr_used"):
                warnings.append("ocr_used")

            questions.append(
                ExtractedQuestion(
                    order_index=len(questions),
                    source_question_number=active_q.get("number"),
                    source_question_label=active_q.get("label"),
                    section_name=active_q.get("section"),
                    subject_name=active_q.get("subject"),
                    set_code=active_q.get("set_code"),
                    page_start=active_q["page_start"],
                    page_end=active_q["page_end"],
                    question_text=stem,
                    question_hi=question_hi,
                    question_en=question_en,
                    language=lang,
                    question_type=q_type,
                    options=options,
                    inline_answer_label=inline_lbl,
                    inline_answer_index=inline_idx,
                    inline_explanation=inline_exp,
                    passage_id=active_q.get("passage_id"),
                    passage_text=active_q.get("passage_text"),
                    y_start=y_start,
                    y_end=y_end,
                    ocr_used=bool(active_q.get("ocr_used")),
                    extraction_method=str(active_q.get("extraction_method") or "text_layer"),
                    raw_source_text="\n".join(active_q.get("raw_snippets") or []) or None,
                    warnings=warnings,
                    provenance={
                        "strategy": self.name,
                        "page_start": active_q["page_start"],
                        "page_end": active_q["page_end"],
                        "extraction_method": str(active_q.get("extraction_method") or "text_layer"),
                        "raw_block_text": raw_body,
                    },
                )
            )
            active_q = None

        for page in pages:
            if page.page_number in answer_only_pages:
                continue

            page_text = page.text
            split_idx = find_answer_key_split_index(page_text)
            if split_idx is not None:
                page_text = page_text[:split_idx]
            if not page_text.strip():
                continue

            raw_lines = [ln.strip() for ln in page_text.splitlines() if ln.strip() and not is_promotional_noise_line(ln.strip())]
            for line_idx, line in enumerate(raw_lines):
                norm_line = normalize_digits(line)
                next_line = normalize_digits(raw_lines[line_idx + 1]) if line_idx + 1 < len(raw_lines) else ""

                # Track paper set code headers
                set_match = SET_CODE_RE.search(norm_line)
                if set_match and len(norm_line) <= 60:
                    current_set = set_match.group(1).upper()

                # Track section/subject headers
                sec_match = SECTION_HEADER_RE.match(norm_line)
                if sec_match and len(norm_line) <= 100:
                    flush_question()
                    in_passage_block = False
                    current_section = line[:160]
                    subject_guess = sec_match.group(2) or sec_match.group(3)
                    current_subject = subject_guess.strip()[:160] if subject_guess else current_section
                    continue

                # Track shared passage / directions
                pass_match = _PASSAGE_HEADER_RE.match(norm_line)
                if pass_match:
                    flush_question()
                    in_passage_block = True
                    passage_lines = [line]
                    active_passage_id = f"passage-{uuid.uuid4().hex[:10]}"
                    nums = [g for g in pass_match.groups() if g]
                    if len(nums) >= 2:
                        active_passage_range = (int(nums[0]), int(nums[1]))
                    else:
                        active_passage_range = None
                    active_passage_text = line
                    continue

                # Check if line starts a question
                q_num: int | None = None
                q_label: str | None = None
                q_body = ""

                named_match = _NAMED_QUESTION_RE.match(norm_line)
                if named_match:
                    q_num = int(named_match.group(1))
                    q_label = line[: max(1, len(line) - len(named_match.group(2)))].strip() or f"Q.{q_num}"
                    q_body = line[len(line) - len(named_match.group(2)) :].strip()
                else:
                    generic_match = re.match(r"^\s*(\d{1,4})\s*([.)])\s*(.*)$", norm_line)
                    if generic_match:
                        candidate_num = int(generic_match.group(1))
                        punct = generic_match.group(2)
                        rest = line[generic_match.start(3) :].strip()

                        # Distinguish numeric option markers `1) ... 2) ...` inside an active question
                        # from a new question number!
                        is_numeric_option = False
                        if active_q is not None and 1 <= candidate_num <= 5:
                            joined_so_far = "\n".join(active_q["lines"])
                            _, existing_opts = _extract_options_from_text(joined_so_far)
                            if (
                                (punct == ")" and len(existing_opts) == candidate_num - 1)
                                or (len(existing_opts) > 0 and candidate_num == len(existing_opts) + 1)
                                or (
                                    len(existing_opts) == 0
                                    and candidate_num == 1
                                    and active_q.get("number") is not None
                                    and active_q["number"] != 1
                                    and not _looks_like_question_start(rest)
                                )
                            ):
                                is_numeric_option = True

                        is_math_or_year_fragment = False
                        if not is_numeric_option and active_q is not None:
                            prev_num = active_q.get("number")
                            norm_rest = normalize_digits(rest)
                            if candidate_num >= 1900 and (prev_num or 0) < 1500:
                                is_math_or_year_fragment = True
                            elif not norm_rest and next_line and re.match(r"^\d+(?:/\d+)?\s*%", next_line):
                                is_math_or_year_fragment = True
                            elif prev_num is not None and candidate_num != prev_num + 1:
                                if not norm_rest and next_line and re.match(r"^\d[\d\s./+\-=×x÷()%]*%?", next_line):
                                    is_math_or_year_fragment = True
                                elif norm_rest and len(norm_rest) <= 18 and re.match(
                                    r"^[\d\s./+\-=×x÷()%]+(?:%|हैं।?|is)?$", norm_rest, re.IGNORECASE
                                ):
                                    is_math_or_year_fragment = True

                        if not is_numeric_option and not is_math_or_year_fragment:
                            q_num = candidate_num
                            q_label = f"{candidate_num}{punct}"
                            q_body = rest

                if q_num is not None:
                    if in_passage_block:
                        in_passage_block = False
                        active_passage_text = "\n".join(passage_lines).strip()
                    flush_question()

                    use_passage_id: str | None = None
                    use_passage_text: str | None = None
                    if active_passage_text:
                        if active_passage_range is None:
                            use_passage_id = active_passage_id
                            use_passage_text = active_passage_text
                        elif active_passage_range[0] <= q_num <= active_passage_range[1]:
                            use_passage_id = active_passage_id
                            use_passage_text = active_passage_text
                        elif q_num > active_passage_range[1]:
                            active_passage_id = None
                            active_passage_text = None
                            active_passage_range = None

                    active_q = {
                        "number": q_num,
                        "label": q_label,
                        "lines": [q_body] if q_body else [],
                        "section": current_section,
                        "subject": current_subject,
                        "set_code": current_set,
                        "page_start": page.page_number,
                        "page_end": page.page_number,
                        "ocr_used": page.ocr_used,
                        "extraction_method": page.extraction_method,
                        "page_warnings": list(page.warnings),
                        "raw_snippets": [page.raw_text] if page.raw_text and page.ocr_used else [],
                        "blocks": list(page.blocks),
                        "passage_id": use_passage_id,
                        "passage_text": use_passage_text,
                    }
                    continue

                if in_passage_block:
                    passage_lines.append(line)
                    active_passage_text = "\n".join(passage_lines).strip()
                    continue

                if active_q is not None:
                    active_q["lines"].append(line)
                    active_q["page_end"] = page.page_number
                    if page.ocr_used:
                        active_q["ocr_used"] = True
                        active_q["extraction_method"] = page.extraction_method
                    for pw in page.warnings:
                        if pw not in active_q["page_warnings"]:
                            active_q["page_warnings"].append(pw)

        flush_question()
        return questions


class QuestionExtractionEngine:
    """Orchestrates pluggable question extraction strategies."""

    def __init__(self, strategies: list[QuestionExtractionStrategy] | None = None) -> None:
        self.strategies = strategies or [GeneralExamQuestionStrategy()]

    def extract(self, pages: list[ExtractedPage], structure: DocumentStructure) -> list[ExtractedQuestion]:
        for strategy in self.strategies:
            extracted = strategy.extract(pages, structure)
            if extracted:
                return extracted
        return []
