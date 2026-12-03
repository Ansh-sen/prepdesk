from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator


def validate_password(password: str) -> str:
    if len(password) < 12:
        raise ValueError("Password must be at least 12 characters.")
    if not any(character.isupper() for character in password):
        raise ValueError("Password must contain an uppercase letter.")
    if not any(character.islower() for character in password):
        raise ValueError("Password must contain a lowercase letter.")
    if not any(character.isdigit() for character in password):
        raise ValueError("Password must contain a digit.")
    if not any(character in "!@#$%^&*()-_=+[]{};:,.?/\\|" for character in password):
        raise ValueError("Password must contain a special character.")
    return password


def _clean_required_name(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 2:
        raise ValueError("Full name must be at least 2 characters.")
    if len(cleaned) > 120:
        raise ValueError("Full name must be at most 120 characters.")
    return cleaned


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)

    @field_validator("full_name")
    @classmethod
    def valid_full_name(cls, value: str) -> str:
        return _clean_required_name(value)

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        return validate_password(value)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class InstitutionMembershipSummary(BaseModel):
    institution_id: UUID
    name: str
    slug: str
    role: str


class ProfileResponse(BaseModel):
    id: UUID
    full_name: str | None
    email: str
    preferred_language: str
    target_examination: str | None
    profile_picture_url: str | None
    roles: list[str]
    institutions: list[InstitutionMembershipSummary] = Field(default_factory=list)
    created_at: datetime


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, max_length=120)
    preferred_language: str | None = None
    target_examination: str | None = Field(default=None, max_length=120)
    profile_picture_url: str | None = Field(default=None, max_length=2048)

    @field_validator("full_name")
    @classmethod
    def valid_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_required_name(value)

    @field_validator("target_examination", "profile_picture_url")
    @classmethod
    def blank_to_none(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("preferred_language")
    @classmethod
    def supported_language(cls, value: str | None) -> str | None:
        if value not in (None, "hi", "en"):
            raise ValueError("preferred_language must be 'hi' or 'en'.")
        return value


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)

    @field_validator("new_password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        return validate_password(value)


class RoleUpdateRequest(BaseModel):
    role: str = Field(min_length=1, max_length=40)


class StatusUpdateRequest(BaseModel):
    is_active: bool


class UserAdminResponse(BaseModel):
    id: UUID
    email: str | None
    full_name: str | None
    is_active: bool
    roles: list[str]
    created_at: datetime


class QuestionOptionUpdateItem(BaseModel):
    option_number: int = Field(ge=0, le=9)
    option_label: str | None = Field(default=None, max_length=16)
    text_hi: str | None = None
    text_en: str | None = None


class QuestionReviewUpdateRequest(BaseModel):
    source_question_number: int | None = Field(default=None, ge=1, le=9999)
    source_question_label: str | None = Field(default=None, max_length=40)
    section_name: str | None = Field(default=None, max_length=160)
    subject_name: str | None = Field(default=None, max_length=160)
    question_hi: str | None = None
    question_en: str | None = None
    explanation_hi: str | None = None
    explanation_en: str | None = None
    passage_text: str | None = None
    language: str | None = None
    question_type: str | None = None
    options: list[QuestionOptionUpdateItem] | None = None
    answer_status: str | None = None
    verified_option_number: int | None = Field(default=None, ge=0, le=9)
    verification_status: str | None = None

    @field_validator("language")
    @classmethod
    def valid_language(cls, value: str | None) -> str | None:
        if value is not None and value not in {"hi", "en", "bilingual", "unknown"}:
            raise ValueError("language must be 'hi', 'en', 'bilingual', or 'unknown'.")
        return value

    @field_validator("question_type")
    @classmethod
    def valid_qtype(cls, value: str | None) -> str | None:
        if value is not None and value not in {"mcq", "passage_mcq", "assertion_reason", "numerical", "unknown"}:
            raise ValueError("Unsupported question_type.")
        return value

    @field_validator("answer_status")
    @classmethod
    def valid_answer_status(cls, value: str | None) -> str | None:
        if value is not None and value not in {"unverified", "verified", "disputed", "no_key"}:
            raise ValueError("answer_status must be 'unverified', 'verified', 'disputed', or 'no_key'.")
        return value

    @field_validator("verification_status")
    @classmethod
    def valid_verification_status(cls, value: str | None) -> str | None:
        if value is not None and value not in {"pending_review", "needs_review", "verified", "published", "failed"}:
            raise ValueError("Invalid verification_status.")
        return value


class AnswerKeyEntryUpdate(BaseModel):
    question_id: UUID | None = None
    question_number: int | None = Field(default=None, ge=1, le=9999)
    option_index: int | None = Field(default=None, ge=0, le=9)
    option_label: str | None = Field(default=None, max_length=16)
    answer_status: str | None = None
    explanation: str | None = None

    @field_validator("answer_status")
    @classmethod
    def valid_answer_status(cls, value: str | None) -> str | None:
        if value is not None and value not in {"unverified", "verified", "disputed", "no_key"}:
            raise ValueError("answer_status must be 'unverified', 'verified', 'disputed', or 'no_key'.")
        return value


class BulkAnswerKeyUpdateRequest(BaseModel):
    entries: list[AnswerKeyEntryUpdate] = Field(min_length=1, max_length=500)


class ReviewCompleteRequest(BaseModel):
    accept_matched_candidates: bool = True
    title: str | None = Field(default=None, min_length=2, max_length=240)
    exam_name: str | None = Field(default=None, max_length=200)
    exam_year: int | None = Field(default=None, ge=1990, le=2035)


class BulkVerifyQuestionsRequest(BaseModel):
    action: str = "verify_matched"
    question_ids: list[UUID] | None = None
    status_filter: list[str] | None = None
    min_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    only_with_matched_answer: bool = False
    only_no_warnings: bool = False

    @field_validator("action")
    @classmethod
    def valid_action(cls, value: str) -> str:
        if value not in {"verify_matched", "mark_no_key"}:
            raise ValueError("action must be 'verify_matched' or 'mark_no_key'.")
        return value


class StartPracticeSessionRequest(BaseModel):
    question_count: int | None = Field(default=None, ge=1, le=5000)
    selection_mode: str = "original"
    include_unverified: bool = False

    @field_validator("selection_mode")
    @classmethod
    def valid_selection_mode(cls, value: str) -> str:
        if value not in {"original", "random", "unattempted", "incorrect"}:
            raise ValueError("selection_mode must be 'original', 'random', 'unattempted', or 'incorrect'.")
        return value


class SavePracticeAnswerRequest(BaseModel):
    selected_option_number: int | None = Field(default=None, ge=0, le=9)
    time_spent_ms: int = Field(default=0, ge=0, le=3_600_000)


class InstitutionCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    slug: str = Field(min_length=2, max_length=100)


class InstitutionRoleAssignRequest(BaseModel):
    institution_id: UUID
    role: str = "TEACHER"


class CreateInstituteExamRequest(BaseModel):
    question_paper_id: UUID
    title: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    question_count: int | None = Field(default=None, ge=1, le=5000)
    duration_minutes: int | None = Field(default=None, ge=1, le=600)
    correct_marks: float = Field(default=1.0, ge=0.0, le=100.0)
    wrong_penalty: float = Field(default=0.0, ge=0.0, le=100.0)
    unanswered_marks: float = Field(default=0.0, ge=-10.0, le=100.0)
    randomize_questions: bool = False
    allow_unkeyed_questions: bool = False
    instructions_text: str | None = None
    available_from: datetime | None = None
    available_until: datetime | None = None
    section_marking: dict[str, "SectionMarkingRule"] | None = None
    integrity_policy: "IntegrityPolicyConfig | None" = None


class TopicReviewUpdateRequest(BaseModel):
    subject: str | None = Field(default=None, max_length=160)
    topic: str | None = Field(default=None, max_length=160)
    subtopic: str | None = Field(default=None, max_length=160)
    difficulty: str | None = None
    review_status: str = "verified"

    @field_validator("difficulty")
    @classmethod
    def valid_difficulty(cls, value: str | None) -> str | None:
        if value is not None and value not in {"easy", "medium", "hard", "unknown"}:
            raise ValueError("difficulty must be 'easy', 'medium', 'hard', or 'unknown'.")
        return value

    @field_validator("review_status")
    @classmethod
    def valid_review_status(cls, value: str) -> str:
        if value not in {"verified", "needs_review", "rejected", "unclassified"}:
            raise ValueError("review_status must be 'verified', 'needs_review', 'rejected', or 'unclassified'.")
        return value


class BulkVerifyTopicsRequest(BaseModel):
    min_confidence: float = Field(default=0.72, ge=0.0, le=1.0)
    question_ids: list[UUID] | None = None


class SectionMarkingRule(BaseModel):
    correct_marks: float = Field(ge=0.0, le=100.0)
    wrong_penalty: float = Field(ge=0.0, le=100.0)
    unanswered_marks: float = Field(default=0.0, ge=-10.0, le=100.0)


class IntegrityPolicyConfig(BaseModel):
    fullscreen_required: bool = True
    max_tab_switches: int = Field(default=2, ge=0, le=50)
    max_fullscreen_exits: int = Field(default=2, ge=0, le=50)
    max_focus_losses: int = Field(default=3, ge=0, le=50)
    block_copy_paste: bool = True
    block_context_menu: bool = True
    auto_submit_on_violation: bool = True
    max_total_violations: int = Field(default=3, ge=1, le=100)
    warning_threshold: int = Field(default=1, ge=1, le=50)


class ExamConfigCreateRequest(BaseModel):
    question_paper_id: UUID
    title: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    duration_minutes: int = Field(ge=1, le=600)
    question_count: int | None = Field(default=None, ge=1, le=5000)
    correct_marks: float = Field(default=1.0, ge=0.0, le=100.0)
    wrong_penalty: float = Field(default=0.0, ge=0.0, le=100.0)
    unanswered_marks: float = Field(default=0.0, ge=-10.0, le=100.0)
    section_marking: dict[str, SectionMarkingRule] | None = None
    randomize_questions: bool = False
    allow_unkeyed_questions: bool = False
    instructions_text: str | None = None
    available_from: datetime | None = None
    available_until: datetime | None = None
    integrity_policy: IntegrityPolicyConfig = Field(default_factory=IntegrityPolicyConfig)
    include_unverified: bool = False


class SaveExamAnswerRequest(BaseModel):
    selected_option_number: int | None = Field(default=None, ge=0, le=9)
    is_marked_for_review: bool | None = None
    is_visited: bool | None = None
    time_spent_ms: int | None = Field(default=None, ge=0, le=7_200_000)
    time_spent_delta_ms: int = Field(default=0, ge=0, le=600_000)


class RecordIntegrityEventRequest(BaseModel):
    event_type: str
    metadata: dict | None = None

    @field_validator("event_type")
    @classmethod
    def valid_event_type(cls, value: str) -> str:
        allowed = {
            "visibility_hidden",
            "window_blur",
            "fullscreen_exit",
            "fullscreen_enter",
            "tab_switch",
            "reconnected",
            "copy_attempt",
            "paste_attempt",
            "context_menu_attempt",
            "route_leave_attempt",
            "exam_started",
        }
        if value not in allowed:
            raise ValueError("Unsupported integrity event_type.")
        return value


class PendingExamAnswerItem(BaseModel):
    question_id: UUID
    selected_option_number: int | None = Field(default=None, ge=0, le=9)
    is_marked_for_review: bool | None = None
    is_visited: bool | None = None
    time_spent_ms: int | None = Field(default=None, ge=0, le=7_200_000)


class SubmitExamRequest(BaseModel):
    pending_answers: list[PendingExamAnswerItem] | None = None

