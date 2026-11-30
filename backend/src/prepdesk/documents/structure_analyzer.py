import re
from typing import Any

from prepdesk.documents.pdf_extractor import normalize_digits
from prepdesk.documents.types import DetectedSection, DocumentStructure, ExtractedPage

EXAM_NAME_PATTERNS = (
    re.compile(r"\b(UPSC(?:\s+CSE|\s+CDS|\s+NDA)?)\b", re.IGNORECASE),
    re.compile(r"\b(SSC\s+(?:CGL|CHSL|MTS|GD|CPO|JE))\b", re.IGNORECASE),
    re.compile(r"\b(UPPSC|BPSC|MPPSC|RAS|RPSC|WBCS|UKPSC|HPSC)\b", re.IGNORECASE),
    re.compile(r"\b(IBPS\s+(?:PO|Clerk|SO)|SBI\s+(?:PO|Clerk)|RBI\s+Grade\s+B)\b", re.IGNORECASE),
    re.compile(r"\b(RRB\s+(?:NTPC|ALP|JE|Group\s+D)|NEET(?:\s+UG)?|JEE\s+(?:Main|Advanced)|CUET|CTET|UPTET|GATE|CLAT)\b", re.IGNORECASE),
)

ANSWER_KEY_HEADER_RE = re.compile(
    r"^\s*(?:"
    r"answer\s*keys?|hints?\s*(?:&|and)\s*solutions?|solutions?\s*(?:&|and)\s*answer\s*key|उत्तर\s*कुंजी|व्याख्या\s*सहित\s*उत्तर"
    r"|(?:correct\s*answers?|सही\s*उत्तर)\s*(?:[:\-–—.]\s*)?$"
    r")(?=\s|$|[:\-–—.)])",
    re.IGNORECASE,
)

SECTION_HEADER_RE = re.compile(
    r"^\s*(?:(?:section|part|भाग|खंड)\s*[-–:]?\s*([A-Z0-9IVX]+|[कखगघ])(?:\s*[-–:]\s*(.+))?|(General\s+(?:Intelligence|Awareness|Knowledge|Studies|Science|English|Hindi)|Quantitative\s+Aptitude|Mathematics|Reasoning|English\s+Comprehension|Hindi\s+Language|Current\s+Affairs|सामान्य\s+(?:ज्ञान|अध्ययन|विज्ञान|बुद्धिमत्ता|हिंदी)|गणित|तर्कशक्ति|अंग्रेजी))\s*$",
    re.IGNORECASE,
)

SET_CODE_RE = re.compile(
    r"(?<![A-Za-z0-9\u0900-\u097F])(?:set|booklet(?:\s+code)?|series|paper\s*code|test\s*code|सेट|सीरीज)\s*[-–:]?\s*\(?([A-D]|[1-4])\)?(?![A-Za-z0-9])",
    re.IGNORECASE,
)

YEAR_RE = re.compile(r"\b(199\d|20[0-3]\d)\b")

ANSWER_LINE_RE = re.compile(
    r"^\s*(?:(?:Q\.?\s*)?\d{1,4}\s*[.):\-–—]\s*\(?[A-Ja-j1-9कखगघ]\)?(?:\s|$)|Question\s+\d{1,4}\s*[—\-:\u00b7•]*\s*Correct\s+Option)",
    re.IGNORECASE,
)

QUESTION_START_RE = re.compile(
    r"^\s*(?:Q\.?\s*|Question\s+|प्रश्न\s*|प्र\.?\s*)?(\d{1,4})\s*[.)]\s+\S",
    re.IGNORECASE,
)

_NOISE_BANNER_RE = re.compile(
    r"^(?:"
    r"download\s+(?:the\s+)?winners?\s+app.*|"
    r"https?://play\.google\.com/store/apps\S*|"
    r"विनर्स\s+इंस्टीट्यूट.*|"
    r"\d+\s*\(Most\s+Important\s+MCQ.*|"
    r"page\s+\d+(?:\s+of\s+\d+)?"
    r")$",
    re.IGNORECASE,
)


def is_promotional_noise_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return True
    if _NOISE_BANNER_RE.match(normalize_digits(stripped)):
        return True
    if "download the winners app" in stripped.lower():
        return True
    return False

INSTRUCTION_START_RE = re.compile(
    r"^\s*(?:general\s+instructions?|instructions?\s+to\s+candidates?|important\s+instructions?|सामान्य\s+निर्देश|निर्देश)(?=\s|$|[:\-–—.)])",
    re.IGNORECASE,
)


def _extract_marking_scheme(text: str) -> dict[str, Any] | None:
    normalized = normalize_digits(text)
    positive_match = re.search(
        r"(?:\+(\d+(?:\.\d+)?)\s*marks?|each\s+question\s+carries\s+(\d+(?:\.\d+)?)\s*marks?|प्रत्येक\s+प्रश्न\s+(\d+(?:\.\d+)?)\s*अंक)",
        normalized,
        re.IGNORECASE,
    )
    negative_match = re.search(
        r"(?:negative\s+marking\s*(?:of|:)?\s*(\d+(?:\.\d+)?(?:/\d+)?)|-(\d+(?:\.\d+)?)\s*marks?|(\d+/\d+)\s*(?:marks?\s*)?deducted|ऋणात्मक\s+अंकन\s*(\d+(?:\.\d+)?(?:/\d+)?))",
        normalized,
        re.IGNORECASE,
    )
    if not positive_match and not negative_match:
        return None

    correct_marks: float | None = None
    if positive_match:
        val = next((g for g in positive_match.groups() if g), None)
        if val:
            correct_marks = float(val)

    wrong_penalty: float | None = None
    if negative_match:
        val = next((g for g in negative_match.groups() if g), None)
        if val:
            if "/" in val:
                num, den = val.split("/", 1)
                if float(den) != 0:
                    wrong_penalty = round(float(num) / float(den), 4)
            else:
                wrong_penalty = float(val)

    return {
        "correct_marks": correct_marks,
        "wrong_penalty": wrong_penalty,
    }


def find_answer_key_split_index(page_text: str) -> int | None:
    """Return character offset where an answer-key/solution block begins inside page_text."""
    lines = page_text.splitlines(keepends=True)
    offset = 0
    for line in lines:
        if ANSWER_KEY_HEADER_RE.match(normalize_digits(line)):
            return offset
        offset += len(line)
    return None


class DocumentStructureAnalyzer:
    """Detects title, exam metadata, instructions, sections, sets, and answer-key pages."""

    def analyze(self, pages: list[ExtractedPage]) -> DocumentStructure:
        structure = DocumentStructure()
        if not pages:
            structure.warnings.append("empty_document")
            return structure

        first_pages_text = "\n".join(page.text for page in pages[:2])
        normalized_first = normalize_digits(first_pages_text)

        # Title: top meaningful non-question line on page 1 (or page 2 if page 1 is ad/cover)
        candidate_title_pages = pages[:2]
        for cand_page in candidate_title_pages:
            for line in [l.strip() for l in cand_page.text.splitlines() if l.strip()][:10]:
                if is_promotional_noise_line(line):
                    continue
                norm_line = normalize_digits(line)
                if (
                    len(line) >= 4
                    and not QUESTION_START_RE.match(norm_line)
                    and not INSTRUCTION_START_RE.match(norm_line)
                    and not ANSWER_KEY_HEADER_RE.match(norm_line)
                    and not re.match(r"^(?:page\s+\d+|\d+\s*/\s*\d+|\.+)$", norm_line, re.IGNORECASE)
                ):
                    structure.title = line[:240]
                    break
            if structure.title:
                break

        # Exam name & year
        for pattern in EXAM_NAME_PATTERNS:
            match = pattern.search(normalized_first)
            if match:
                structure.exam_name = match.group(1).strip()
                break

        year_match = YEAR_RE.search(normalized_first)
        if year_match:
            structure.exam_year = int(year_match.group(1))

        # Instructions & marking scheme on first 2 pages
        instruction_lines: list[str] = []
        in_instructions = False
        for line in [l.strip() for l in first_pages_text.splitlines() if l.strip()]:
            norm_line = normalize_digits(line)
            if INSTRUCTION_START_RE.match(norm_line):
                in_instructions = True
                continue
            if in_instructions:
                if QUESTION_START_RE.match(norm_line) or SECTION_HEADER_RE.match(norm_line) or ANSWER_KEY_HEADER_RE.match(norm_line):
                    break
                instruction_lines.append(line)
                if len(instruction_lines) >= 20:
                    break
        if instruction_lines:
            structure.instructions_text = "\n".join(instruction_lines)

        structure.marking_scheme = _extract_marking_scheme(first_pages_text)

        # Scan all pages for sections, paper codes, and answer-key boundaries
        in_answer_key_section = False
        seen_sets: list[str] = []

        for page in pages:
            lines = [line.strip() for line in page.text.splitlines() if line.strip()]
            norm_lines = [normalize_digits(line) for line in lines]

            for match in SET_CODE_RE.finditer(normalize_digits(page.text)):
                code = match.group(1).upper()
                if code not in seen_sets:
                    seen_sets.append(code)

            split_idx = find_answer_key_split_index(page.text)
            if split_idx is not None:
                in_answer_key_section = True
                if page.page_number not in structure.answer_key_pages:
                    structure.answer_key_pages.append(page.page_number)
                if split_idx > 20 and page.page_number not in structure.question_region_pages:
                    structure.question_region_pages.append(page.page_number)
            elif in_answer_key_section:
                if page.page_number not in structure.answer_key_pages:
                    structure.answer_key_pages.append(page.page_number)
            else:
                # Heuristic fallback for pages of pure answer keys without an explicit header
                answer_like = sum(1 for ln in norm_lines if ANSWER_LINE_RE.match(ln))
                has_options = any(
                    re.search(r"(?:^|\s)\([A-Da-dकखगघ]\)|[A-Da-dकखगघ]\.\s+\S", ln)
                    for ln in norm_lines
                )
                if len(norm_lines) >= 2 and answer_like >= max(2, int(len(norm_lines) * 0.5)) and not has_options:
                    structure.answer_key_pages.append(page.page_number)
                else:
                    structure.question_region_pages.append(page.page_number)

            # Sections (only outside answer-key-only pages unless clearly section markers)
            for idx, norm_line in enumerate(norm_lines):
                sec_match = SECTION_HEADER_RE.match(norm_line)
                if sec_match and len(norm_line) <= 100:
                    raw_sec_name = lines[idx]
                    subject_guess = sec_match.group(2) or sec_match.group(3)
                    if structure.sections and structure.sections[-1].end_page < page.page_number:
                        structure.sections[-1].end_page = page.page_number - 1
                    structure.sections.append(
                        DetectedSection(
                            name=raw_sec_name[:160],
                            subject_name=subject_guess.strip()[:160] if subject_guess else None,
                            start_page=page.page_number,
                            end_page=page.page_number,
                        )
                    )

        if structure.sections:
            structure.sections[-1].end_page = pages[-1].page_number

        structure.paper_codes = seen_sets
        if len(seen_sets) > 1:
            structure.warnings.append("multiple_paper_codes_detected")
        if not structure.answer_key_pages:
            structure.warnings.append("no_dedicated_answer_key_section_detected")

        return structure
