from dataclasses import dataclass, field
from typing import Any


@dataclass(slots=True)
class TextBlock:
    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    column: int = 0


@dataclass(slots=True)
class PageImageInfo:
    xref: int
    x0: float
    y0: float
    x1: float
    y1: float
    width: int
    height: int
    area_ratio: float


@dataclass(slots=True)
class ExtractedPage:
    page_number: int
    width: float
    height: float
    raw_text: str
    text: str
    ocr_text: str = ""
    extraction_method: str = "text_layer"
    detected_fonts: list[str] = field(default_factory=list)
    hindi_quality: dict[str, Any] = field(default_factory=dict)
    blocks: list[TextBlock] = field(default_factory=list)
    images: list[PageImageInfo] = field(default_factory=list)
    ocr_used: bool = False
    ocr_available: bool = True
    char_count: int = 0
    warnings: list[str] = field(default_factory=list)


@dataclass(slots=True)
class DetectedSection:
    name: str
    subject_name: str | None = None
    set_code: str | None = None
    start_page: int = 1
    end_page: int = 1
    question_start: int | None = None
    question_end: int | None = None


@dataclass(slots=True)
class DocumentStructure:
    title: str | None = None
    exam_name: str | None = None
    exam_year: int | None = None
    instructions_text: str | None = None
    marking_scheme: dict[str, Any] | None = None
    sections: list[DetectedSection] = field(default_factory=list)
    question_region_pages: list[int] = field(default_factory=list)
    answer_key_pages: list[int] = field(default_factory=list)
    paper_codes: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


@dataclass(slots=True)
class ExtractedOption:
    option_number: int
    option_label: str
    text: str
    text_hi: str | None = None
    text_en: str | None = None


@dataclass(slots=True)
class ExtractedQuestion:
    order_index: int
    source_question_number: int | None
    source_question_label: str | None
    section_name: str | None
    subject_name: str | None
    set_code: str | None
    page_start: int
    page_end: int
    question_text: str
    question_hi: str | None
    question_en: str | None
    language: str
    question_type: str
    options: list[ExtractedOption] = field(default_factory=list)
    inline_answer_label: str | None = None
    inline_answer_index: int | None = None
    inline_explanation: str | None = None
    passage_id: str | None = None
    passage_text: str | None = None
    y_start: float | None = None
    y_end: float | None = None
    source_image_refs: list[dict[str, Any]] = field(default_factory=list)
    ocr_used: bool = False
    extraction_method: str = "text_layer"
    raw_source_text: str | None = None
    warnings: list[str] = field(default_factory=list)
    provenance: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class ExtractedAnswerEntry:
    question_number: int
    question_label: str | None
    section_name: str | None
    set_code: str | None
    option_label: str
    option_index: int | None
    explanation: str | None
    source_page: int
    source_kind: str
    confidence: float
    raw_line: str = ""
    warnings: list[str] = field(default_factory=list)


@dataclass(slots=True)
class MatchedAnswerResult:
    candidate_option_number: int | None
    candidate_answer_label: str | None
    answer_source: str
    answer_source_page: int | None
    explanation: str | None
    answer_key_confidence: float | None
    answer_match_confidence: float | None
    warnings: list[str] = field(default_factory=list)


@dataclass(slots=True)
class ValidationOutcome:
    verification_status: str
    extraction_confidence: float
    option_confidence: float
    warnings: list[str] = field(default_factory=list)
