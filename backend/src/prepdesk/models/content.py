import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from prepdesk.db.base import Base
from prepdesk.models.common import TimestampMixin, UUIDPrimaryKey


class QuestionPaper(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "question_papers"
    __table_args__ = (
        CheckConstraint(
            "(owner_user_id IS NOT NULL AND institution_id IS NULL) OR "
            "(owner_user_id IS NULL AND institution_id IS NOT NULL)",
            name="ck_question_papers_owner_scope",
        ),
        CheckConstraint("page_count > 0", name="ck_question_papers_page_count"),
        CheckConstraint(
            "status IN ('uploaded', 'processing', 'needs_review', 'review_required', "
            "'verified', 'published', 'ready', 'failed', 'archived')",
            name="ck_question_papers_status",
        ),
        Index("ix_question_papers_owner_status", "owner_user_id", "status"),
        Index("ix_question_papers_institution_status", "institution_id", "status"),
    )

    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    institution_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=True,
    )
    uploaded_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    exam_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("exams.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(500), nullable=False, unique=True)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="uploaded", server_default="uploaded"
    )
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    file_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mime_type: Mapped[str | None] = mapped_column(String(120), nullable=True)
    exam_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    exam_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    instructions_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    marking_scheme_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    document_metadata_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    review_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    uploaded_by: Mapped["User"] = relationship(
        back_populates="uploaded_papers",
        foreign_keys=[uploaded_by_user_id],
    )
    institution: Mapped["Institution | None"] = relationship(back_populates="papers")
    exam: Mapped["Exam | None"] = relationship(back_populates="papers")
    processing_jobs: Mapped[list["ProcessingJob"]] = relationship(
        back_populates="paper",
        cascade="all, delete-orphan",
        order_by="ProcessingJob.created_at.desc()",
    )
    questions: Mapped[list["Question"]] = relationship(
        back_populates="paper",
        order_by="Question.order_index",
    )
    tests: Mapped[list["Test"]] = relationship(back_populates="question_paper")


class ProcessingJob(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "processing_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'processing', 'needs_review', 'review_required', 'completed', 'failed')",
            name="ck_processing_jobs_status",
        ),
        CheckConstraint("retry_count >= 0", name="ck_processing_jobs_retry_count"),
        Index("ix_processing_jobs_status_created", "status", "created_at"),
        Index(
            "uq_processing_jobs_active_paper",
            "paper_id",
            unique=True,
            sqlite_where=text("status IN ('queued', 'processing')"),
            postgresql_where=text("status IN ('queued', 'processing')"),
        ),
    )

    paper_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("question_papers.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="queued", server_default="queued"
    )
    extractor_version: Mapped[str | None] = mapped_column(String(80), nullable=True)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    error_code: Mapped[str | None] = mapped_column(String(80), nullable=True)
    safe_error_message: Mapped[str | None] = mapped_column(String(500), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    current_stage: Mapped[str | None] = mapped_column(String(60), nullable=True)
    total_pages: Mapped[int | None] = mapped_column(Integer, nullable=True)
    processed_pages: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ocr_pages_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    stage_details_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    paper: Mapped[QuestionPaper] = relationship(back_populates="processing_jobs")


class Question(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "questions"
    __table_args__ = (
        CheckConstraint("page_start >= 1", name="ck_questions_page_start"),
        CheckConstraint(
            "page_end IS NULL OR page_end >= page_start",
            name="ck_questions_page_end",
        ),
        CheckConstraint(
            "answer_status IN ('unverified', 'verified', 'disputed', 'no_key')",
            name="ck_questions_answer_status",
        ),
        CheckConstraint(
            "(answer_status = 'verified' AND verified_option_number IS NOT NULL) OR "
            "(answer_status != 'verified' AND verified_option_number IS NULL)",
            name="ck_questions_verified_answer",
        ),
        CheckConstraint(
            "(verification_status NOT IN ('verified', 'published')) OR "
            "length(trim(coalesce(question_hi, ''))) > 0 OR "
            "length(trim(coalesce(question_en, ''))) > 0 OR "
            "source_image_refs_json IS NOT NULL",
            name="ck_questions_bilingual_text",
        ),
        CheckConstraint(
            "verified_option_number IS NULL OR verified_option_number BETWEEN 0 AND 9",
            name="ck_questions_verified_option_range",
        ),
        CheckConstraint(
            "candidate_option_number IS NULL OR candidate_option_number BETWEEN 0 AND 9",
            name="ck_questions_candidate_option_range",
        ),
        CheckConstraint(
            "language IN ('hi', 'en', 'bilingual', 'unknown')",
            name="ck_questions_language",
        ),
        CheckConstraint(
            "question_type IN ('mcq', 'passage_mcq', 'assertion_reason', 'numerical', 'unknown')",
            name="ck_questions_type",
        ),
        CheckConstraint(
            "verification_status IN ('pending_review', 'needs_review', 'verified', 'published', 'failed')",
            name="ck_questions_verification_status",
        ),
        CheckConstraint(
            "answer_source IN ('pdf_answer_key', 'inline_answer', 'explanation', 'manual', 'missing', 'ambiguous')",
            name="ck_questions_answer_source",
        ),
        Index("ix_questions_paper_page", "paper_id", "page_start"),
        Index("ix_questions_paper_status", "paper_id", "answer_status"),
        Index("ix_questions_paper_order", "paper_id", "order_index"),
    )

    paper_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("question_papers.id", ondelete="RESTRICT"),
        nullable=False,
    )
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    source_question_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_question_label: Mapped[str | None] = mapped_column(String(40), nullable=True)
    section_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    subject_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    page_start: Mapped[int] = mapped_column(Integer, nullable=False)
    page_end: Mapped[int | None] = mapped_column(Integer, nullable=True)
    question_hi: Mapped[str | None] = mapped_column(Text, nullable=True)
    question_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    explanation_hi: Mapped[str | None] = mapped_column(Text, nullable=True)
    explanation_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    language: Mapped[str] = mapped_column(
        String(20), nullable=False, default="unknown", server_default="unknown"
    )
    question_type: Mapped[str] = mapped_column(
        String(30), nullable=False, default="mcq", server_default="mcq"
    )
    verification_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="pending_review", server_default="pending_review"
    )
    answer_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="unverified", server_default="unverified"
    )
    verified_option_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    candidate_option_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    candidate_answer_label: Mapped[str | None] = mapped_column(String(20), nullable=True)
    answer_source: Mapped[str] = mapped_column(
        String(40), nullable=False, default="missing", server_default="missing"
    )
    answer_source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    extraction_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    option_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    answer_key_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    answer_match_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    ocr_used: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    warnings_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    source_image_refs_json: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    raw_extracted_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    passage_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    passage_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    difficulty: Mapped[str | None] = mapped_column(String(30), nullable=True)
    topic_metadata_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    paper: Mapped[QuestionPaper] = relationship(back_populates="questions")
    options: Mapped[list["QuestionOption"]] = relationship(
        back_populates="question",
        cascade="all, delete-orphan",
        order_by="QuestionOption.option_number",
    )
    topic_links: Mapped[list["QuestionTopic"]] = relationship(
        back_populates="question",
        cascade="all, delete-orphan",
    )
    test_links: Mapped[list["TestQuestion"]] = relationship(back_populates="question")
    attempt_answers: Mapped[list["AttemptAnswer"]] = relationship(
        back_populates="question"
    )
    bookmarks: Mapped[list["Bookmark"]] = relationship(back_populates="question")
    reports: Mapped[list["QuestionReport"]] = relationship(back_populates="question")


class QuestionOption(UUIDPrimaryKey, Base):
    __tablename__ = "question_options"
    __table_args__ = (
        CheckConstraint(
            "option_number BETWEEN 0 AND 9",
            name="ck_question_options_number",
        ),
        CheckConstraint(
            "length(trim(coalesce(text_hi, ''))) > 0 OR "
            "length(trim(coalesce(text_en, ''))) > 0",
            name="ck_question_options_bilingual_text",
        ),
        Index(
            "uq_question_options_question_number",
            "question_id",
            "option_number",
            unique=True,
        ),
    )

    question_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("questions.id", ondelete="CASCADE"),
        nullable=False,
    )
    option_number: Mapped[int] = mapped_column(Integer, nullable=False)
    option_label: Mapped[str | None] = mapped_column(String(16), nullable=True)
    text_hi: Mapped[str | None] = mapped_column(Text, nullable=True)
    text_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_text: Mapped[str | None] = mapped_column(Text, nullable=True)

    question: Mapped[Question] = relationship(back_populates="options")


class QuestionTopic(Base):
    __tablename__ = "question_topics"

    question_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("questions.id", ondelete="CASCADE"),
        primary_key=True,
    )
    topic_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("topics.id", ondelete="RESTRICT"),
        primary_key=True,
    )

    question: Mapped[Question] = relationship(back_populates="topic_links")
    topic: Mapped["Topic"] = relationship(back_populates="question_links")
