import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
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
            "status IN ('uploaded', 'processing', 'review_required', 'ready', 'failed', 'archived')",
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

    uploaded_by: Mapped["User"] = relationship(
        back_populates="uploaded_papers",
        foreign_keys=[uploaded_by_user_id],
    )
    institution: Mapped["Institution | None"] = relationship(back_populates="papers")
    exam: Mapped["Exam | None"] = relationship(back_populates="papers")
    processing_jobs: Mapped[list["ProcessingJob"]] = relationship(
        back_populates="paper",
        cascade="all, delete-orphan",
    )
    questions: Mapped[list["Question"]] = relationship(back_populates="paper")
    tests: Mapped[list["Test"]] = relationship(back_populates="question_paper")


class ProcessingJob(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "processing_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'processing', 'review_required', 'completed', 'failed')",
            name="ck_processing_jobs_status",
        ),
        CheckConstraint("retry_count >= 0", name="ck_processing_jobs_retry_count"),
        Index("ix_processing_jobs_status_created", "status", "created_at"),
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
            "length(trim(coalesce(question_hi, ''))) > 0 OR "
            "length(trim(coalesce(question_en, ''))) > 0",
            name="ck_questions_bilingual_text",
        ),
        CheckConstraint(
            "verified_option_number IS NULL OR verified_option_number BETWEEN 0 AND 3",
            name="ck_questions_verified_option_range",
        ),
        Index("ix_questions_paper_page", "paper_id", "page_start"),
        Index("ix_questions_paper_status", "paper_id", "answer_status"),
    )

    paper_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("question_papers.id", ondelete="RESTRICT"),
        nullable=False,
    )
    source_question_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    page_start: Mapped[int] = mapped_column(Integer, nullable=False)
    page_end: Mapped[int | None] = mapped_column(Integer, nullable=True)
    question_hi: Mapped[str | None] = mapped_column(Text, nullable=True)
    question_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    explanation_hi: Mapped[str | None] = mapped_column(Text, nullable=True)
    explanation_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    answer_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="unverified", server_default="unverified"
    )
    verified_option_number: Mapped[int | None] = mapped_column(Integer, nullable=True)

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
            "option_number BETWEEN 0 AND 3",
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
    text_hi: Mapped[str | None] = mapped_column(Text, nullable=True)
    text_en: Mapped[str | None] = mapped_column(Text, nullable=True)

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

