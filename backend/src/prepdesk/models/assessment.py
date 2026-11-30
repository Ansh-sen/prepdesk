import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from prepdesk.db.base import Base
from prepdesk.models.common import TimestampMixin, UUIDPrimaryKey


class Test(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "tests"
    __table_args__ = (
        CheckConstraint(
            "(owner_user_id IS NOT NULL AND institution_id IS NULL) OR "
            "(owner_user_id IS NULL AND institution_id IS NOT NULL)",
            name="ck_tests_owner_scope",
        ),
        CheckConstraint("correct_marks >= 0", name="ck_tests_correct_marks"),
        CheckConstraint("wrong_penalty >= 0", name="ck_tests_wrong_penalty"),
        CheckConstraint(
            "duration_seconds IS NULL OR duration_seconds > 0",
            name="ck_tests_duration",
        ),
        Index("ix_tests_owner_user", "owner_user_id"),
        Index("ix_tests_institution", "institution_id"),
    )

    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    institution_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=True,
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    question_paper_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("question_papers.id", ondelete="SET NULL"),
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    correct_marks: Mapped[Decimal] = mapped_column(
        Numeric(7, 2), nullable=False, default=Decimal("1"), server_default="1"
    )
    wrong_penalty: Mapped[Decimal] = mapped_column(
        Numeric(7, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    unanswered_marks: Mapped[Decimal] = mapped_column(
        Numeric(7, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(nullable=False, default=True, server_default=text("true"))
    exam_mode_config_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    created_by: Mapped["User"] = relationship(
        back_populates="created_tests",
        foreign_keys=[created_by_user_id],
    )
    institution: Mapped["Institution | None"] = relationship(back_populates="tests")
    question_paper: Mapped["QuestionPaper | None"] = relationship(back_populates="tests")
    question_links: Mapped[list["TestQuestion"]] = relationship(
        back_populates="test",
        cascade="all, delete-orphan",
        order_by="TestQuestion.position",
    )
    attempts: Mapped[list["Attempt"]] = relationship(back_populates="test")


class TestQuestion(Base):
    __tablename__ = "test_questions"
    __table_args__ = (
        CheckConstraint("position >= 0", name="ck_test_questions_position"),
        Index("uq_test_questions_test_position", "test_id", "position", unique=True),
    )

    test_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tests.id", ondelete="CASCADE"), primary_key=True
    )
    question_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("questions.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    test: Mapped[Test] = relationship(back_populates="question_links")
    question: Mapped["Question"] = relationship(back_populates="test_links")


class Attempt(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "attempts"
    __table_args__ = (
        CheckConstraint("mode IN ('practice', 'exam')", name="ck_attempts_mode"),
        CheckConstraint(
            "status IN ('in_progress', 'submitted', 'expired', 'abandoned')",
            name="ck_attempts_status",
        ),
        CheckConstraint(
            "correct_marks_snapshot >= 0 AND wrong_penalty_snapshot >= 0",
            name="ck_attempts_marking_snapshot",
        ),
        CheckConstraint(
            "deadline_at IS NULL OR deadline_at >= started_at",
            name="ck_attempts_deadline",
        ),
        CheckConstraint(
            "submission_reason IS NULL OR submission_reason IN ('manual', 'time_expired', 'integrity_violation', 'system_auto')",
            name="ck_attempts_submission_reason",
        ),
        Index("ix_attempts_user_started", "user_id", "started_at"),
        Index("ix_attempts_test_status", "test_id", "status"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    test_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tests.id", ondelete="RESTRICT"), nullable=False
    )
    mode: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="in_progress", server_default="in_progress"
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    deadline_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    correct_marks_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(7, 2), nullable=False
    )
    wrong_penalty_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(7, 2), nullable=False
    )
    unanswered_marks_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(7, 2), nullable=False
    )
    score: Mapped[Decimal | None] = mapped_column(Numeric(9, 2), nullable=True)
    correct_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    wrong_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    skipped_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    practice_config_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    submission_reason: Mapped[str | None] = mapped_column(String(40), nullable=True)
    evaluated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    evaluation_summary_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    user: Mapped["User"] = relationship(back_populates="attempts")
    test: Mapped[Test] = relationship(back_populates="attempts")
    answers: Mapped[list["AttemptAnswer"]] = relationship(
        back_populates="attempt",
        cascade="all, delete-orphan",
    )
    security_events: Mapped[list["SecurityEvent"]] = relationship(back_populates="attempt")


class AttemptAnswer(UUIDPrimaryKey, Base):
    __tablename__ = "attempt_answers"
    __table_args__ = (
        CheckConstraint(
            "selected_option_number IS NULL OR selected_option_number BETWEEN 0 AND 9",
            name="ck_attempt_answers_selected_option",
        ),
        CheckConstraint(
            "correct_option_number_snapshot IS NULL OR "
            "correct_option_number_snapshot BETWEEN 0 AND 9",
            name="ck_attempt_answers_correct_option",
        ),
        CheckConstraint("time_spent_ms >= 0", name="ck_attempt_answers_time"),
        Index("uq_attempt_answers_attempt_question", "attempt_id", "question_id", unique=True),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    question_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("questions.id", ondelete="RESTRICT"),
        nullable=False,
    )
    selected_option_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    correct_option_number_snapshot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    question_snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    is_correct: Mapped[bool | None] = mapped_column(nullable=True)
    awarded_marks: Mapped[Decimal | None] = mapped_column(Numeric(9, 2), nullable=True)
    time_spent_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_marked_for_review: Mapped[bool] = mapped_column(nullable=False, default=False, server_default=text("false"))
    is_visited: Mapped[bool] = mapped_column(nullable=False, default=False, server_default=text("false"))

    attempt: Mapped[Attempt] = relationship(back_populates="answers")
    question: Mapped["Question"] = relationship(back_populates="attempt_answers")

