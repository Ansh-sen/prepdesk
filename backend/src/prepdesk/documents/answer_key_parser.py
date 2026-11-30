import re

from prepdesk.documents.pdf_extractor import normalize_digits
from prepdesk.documents.question_parser import label_to_option_index
from prepdesk.documents.structure_analyzer import (
    SECTION_HEADER_RE,
    SET_CODE_RE,
    find_answer_key_split_index,
)
from prepdesk.documents.types import DocumentStructure, ExtractedAnswerEntry, ExtractedPage

# Format B: "Question 1 — Correct Option B", "Q. 2: Correct Answer (C)", "प्रश्न 3 - सही उत्तर ख"
_FORMAT_B_RE = re.compile(
    r"(?:Question|Q\.?|प्रश्न|प्र\.?)\s*(\d{1,4})\s*[—\-:–.\u00b7•\s]*\s*(?:Correct\s*(?:Option|Answer)|Ans(?:wer)?|सही\s*उत्तर|उत्तर)\s*(?:is|:|=|-|—|\u00b7)?\s*\(?([A-Za-z0-9क-ञ]{1,3})\)?",
    re.IGNORECASE,
)

# Format D: "1. Option (2) is correct." / "1. (B) Explanation: ..." / "Sol. 1: (C) ..."
_FORMAT_D_OPTION_CORRECT_RE = re.compile(
    r"(?:^|\s)(\d{1,4})\s*[.)]?\s*Option\s*\(?\s*([A-Za-z0-9क-ञ]{1,3})\s*\)?\s*is\s*correct\b(.*)$",
    re.IGNORECASE,
)
_FORMAT_D_SOL_RE = re.compile(
    r"^\s*(?:Sol(?:ution)?\.?|Exp(?:lanation)?\.?|Ans(?:wer)?\.?|व्याख्या|उत्तर)\s*(\d{1,4})\s*[:.)\-–—]\s*\(?([A-Za-z0-9क-ञ]{1,3})\)?(?:\s*[-–:.]?\s*(.*))?$",
    re.IGNORECASE,
)

# Format A / C pairs: "1. B", "2) (C)", "3 - A", "4: ख", "5 | D", multiple pairs per line
_PAIR_RE = re.compile(
    r"(?:^|\s)(?:Q\.?\s*)?(\d{1,4})\s*(?:[.)|:\-–—]+|\s+\|\s*)\s*\(?([A-Za-z0-9क-ञ]{1,3})\)?(?=\s|$|[.,;|])",
    re.IGNORECASE,
)
_BARE_TABLE_PAIR_RE = re.compile(
    r"(?:^|\s)(\d{1,4})\s+\(?([A-Ja-jकखगघङ])\)?(?=\s|$|[.,;|])",
)

_EXPLANATION_CONT_RE = re.compile(
    r"^\s*(?:Exp(?:lanation)?|Solution|Reason|Note|व्याख्या|स्पष्टीकरण)\s*[:\-–—]\s*(.+)$",
    re.IGNORECASE,
)


class AnswerKeyParser:
    """Extracts answer-key entries and explanations from dedicated key sections or tables."""

    def extract(
        self, pages: list[ExtractedPage], structure: DocumentStructure
    ) -> list[ExtractedAnswerEntry]:
        entries: list[ExtractedAnswerEntry] = []
        seen_keys: set[tuple[str | None, str | None, int, int, str]] = set()

        target_pages = (
            [p for p in pages if p.page_number in set(structure.answer_key_pages)]
            if structure.answer_key_pages
            else []
        )

        # Fallback: scan for Format B or Option-is-correct lines across all pages if no key pages flagged
        if not target_pages:
            for page in pages:
                norm_text = normalize_digits(page.text)
                if _FORMAT_B_RE.search(norm_text) or _FORMAT_D_OPTION_CORRECT_RE.search(norm_text):
                    target_pages.append(page)

        current_section: str | None = None
        current_set: str | None = structure.paper_codes[0] if len(structure.paper_codes) == 1 else None
        last_entry: ExtractedAnswerEntry | None = None

        for page in target_pages:
            raw_page_text = page.text
            split_idx = find_answer_key_split_index(raw_page_text)
            if split_idx is not None:
                raw_page_text = raw_page_text[split_idx:]

            for raw_line in raw_page_text.splitlines():
                line = raw_line.strip()
                if not line:
                    continue
                norm_line = normalize_digits(line)

                # Track set/booklet header inside answer-key pages
                set_match = SET_CODE_RE.search(norm_line)
                if set_match and len(norm_line) <= 60:
                    current_set = set_match.group(1).upper()
                    last_entry = None
                    continue

                # Track section header inside answer-key pages
                sec_match = SECTION_HEADER_RE.match(norm_line)
                if sec_match and len(norm_line) <= 100:
                    current_section = line[:160]
                    last_entry = None
                    continue

                # Skip pure table header rows
                if re.match(r"^(?:q\.?\s*no|question|ans(?:wer)?|key|correct|प्रश्न|उत्तर)[\s|/]+", norm_line, re.IGNORECASE):
                    if not re.search(r"\d", norm_line):
                        continue

                # Check explanation continuation line
                exp_cont = _EXPLANATION_CONT_RE.match(norm_line)
                if exp_cont and last_entry is not None:
                    extra = line[exp_cont.start(1) :].strip()
                    last_entry.explanation = f"{last_entry.explanation} {extra}".strip() if last_entry.explanation else extra
                    continue

                # Try Format D: Option (X) is correct
                m_opt_corr = _FORMAT_D_OPTION_CORRECT_RE.search(norm_line)
                if m_opt_corr:
                    q_num = int(m_opt_corr.group(1))
                    lbl = m_opt_corr.group(2).strip()
                    opt_idx = label_to_option_index(lbl)
                    exp_text = m_opt_corr.group(3).strip(" .:-") or None
                    entry = self._make_entry(
                        q_num=q_num,
                        lbl=lbl,
                        opt_idx=opt_idx,
                        section=current_section,
                        set_code=current_set,
                        explanation=exp_text,
                        source_page=page.page_number,
                        source_kind="explanation",
                        confidence=0.88 if opt_idx is not None else 0.30,
                        raw_line=line,
                    )
                    self._append_unique(entries, seen_keys, entry)
                    last_entry = entry
                    continue

                # Try Format D: Sol. 1: (B) explanation...
                m_sol = _FORMAT_D_SOL_RE.match(norm_line)
                if m_sol:
                    q_num = int(m_sol.group(1))
                    lbl = m_sol.group(2).strip()
                    opt_idx = label_to_option_index(lbl)
                    exp_text = m_sol.group(3).strip() if m_sol.group(3) else None
                    entry = self._make_entry(
                        q_num=q_num,
                        lbl=lbl,
                        opt_idx=opt_idx,
                        section=current_section,
                        set_code=current_set,
                        explanation=exp_text,
                        source_page=page.page_number,
                        source_kind="explanation",
                        confidence=0.88 if opt_idx is not None else 0.30,
                        raw_line=line,
                    )
                    self._append_unique(entries, seen_keys, entry)
                    last_entry = entry
                    continue

                # Try Format B: Question 1 — Correct Option B
                format_b_matches = list(_FORMAT_B_RE.finditer(norm_line))
                if format_b_matches:
                    for match in format_b_matches:
                        q_num = int(match.group(1))
                        lbl = match.group(2).strip()
                        opt_idx = label_to_option_index(lbl)
                        remainder = line[match.end() :].strip(" .-:") or None
                        entry = self._make_entry(
                            q_num=q_num,
                            lbl=lbl,
                            opt_idx=opt_idx,
                            section=current_section,
                            set_code=current_set,
                            explanation=remainder,
                            source_page=page.page_number,
                            source_kind="pdf_answer_key",
                            confidence=0.92 if opt_idx is not None else 0.30,
                            raw_line=line,
                        )
                        self._append_unique(entries, seen_keys, entry)
                        last_entry = entry
                    continue

                # Try Format A / C: 1. B   2. C   3. A or 1 | B | 2 | C
                pair_matches = list(_PAIR_RE.finditer(norm_line))
                if not pair_matches and len(norm_line) <= 100:
                    pair_matches = list(_BARE_TABLE_PAIR_RE.finditer(norm_line))

                if pair_matches:
                    # Check if single entry has trailing explanation after the answer label
                    trailing_exp: str | None = None
                    if len(pair_matches) == 1:
                        tail = line[pair_matches[0].end() :].strip()
                        if len(tail) >= 6:
                            trailing_exp = re.sub(r"^(?:Exp(?:lanation)?|Solution|व्याख्या)\s*[:\-–—]\s*", "", tail, flags=re.IGNORECASE).strip()

                    for match in pair_matches:
                        q_num = int(match.group(1))
                        lbl = match.group(2).strip()
                        opt_idx = label_to_option_index(lbl)
                        entry = self._make_entry(
                            q_num=q_num,
                            lbl=lbl,
                            opt_idx=opt_idx,
                            section=current_section,
                            set_code=current_set,
                            explanation=trailing_exp if len(pair_matches) == 1 else None,
                            source_page=page.page_number,
                            source_kind="pdf_answer_key",
                            confidence=0.92 if opt_idx is not None else 0.30,
                            raw_line=line,
                        )
                        self._append_unique(entries, seen_keys, entry)
                        last_entry = entry
                    continue

                # Append continuation text to previous explanation entry
                if last_entry is not None and last_entry.source_kind == "explanation":
                    last_entry.explanation = (
                        f"{last_entry.explanation} {line}".strip() if last_entry.explanation else line
                    )

        return entries

    @staticmethod
    def _make_entry(
        *,
        q_num: int,
        lbl: str,
        opt_idx: int | None,
        section: str | None,
        set_code: str | None,
        explanation: str | None,
        source_page: int,
        source_kind: str,
        confidence: float,
        raw_line: str,
    ) -> ExtractedAnswerEntry:
        warnings = ["invalid_answer_label"] if opt_idx is None else []
        return ExtractedAnswerEntry(
            question_number=q_num,
            question_label=str(q_num),
            section_name=section,
            set_code=set_code,
            option_label=lbl,
            option_index=opt_idx,
            explanation=explanation,
            source_page=source_page,
            source_kind=source_kind,
            confidence=confidence,
            raw_line=raw_line,
            warnings=warnings,
        )

    @staticmethod
    def _append_unique(
        entries: list[ExtractedAnswerEntry],
        seen_keys: set[tuple[str | None, str | None, int, int, str]],
        entry: ExtractedAnswerEntry,
    ) -> None:
        sig = (
            entry.set_code,
            entry.section_name,
            entry.question_number,
            entry.source_page,
            entry.option_label.upper(),
        )
        if sig not in seen_keys:
            seen_keys.add(sig)
            entries.append(entry)
