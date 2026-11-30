import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    Uuid,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from prepdesk.db.base import Base
from prepdesk.models.common import TimestampMixin, UUIDPrimaryKey


class SecurityEvent(UUIDPrimaryKey, Base):
    __tablename__ = "security_events"
    __table_args__ = (
        CheckConstraint(
            "event_type IN ('visibility_hidden', 'window_blur', 'fullscreen_exit', "
            "'fullscreen_enter', 'tab_switch', 'reconnected', 'copy_attempt', "
            "'paste_attempt', 'context_menu_attempt', 'route_leave_attempt', 'exam_started')",
            name="ck_security_events_type",
        ),
        Index("ix_security_events_attempt_time", "attempt_id", "occurred_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    attempt_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("attempts.id", ondelete="SET NULL"), nullable=True
    )
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    metadata_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    user: Mapped["User"] = relationship(back_populates="security_events")
    attempt: Mapped["Attempt | None"] = relationship(back_populates="security_events")


class Bookmark(UUIDPrimaryKey, Base):
    __tablename__ = "bookmarks"
    __table_args__ = (
        UniqueConstraint("user_id", "question_id", name="uq_bookmarks_user_question"),
        Index("ix_bookmarks_user_created", "user_id", "created_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    question_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("questions.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="bookmarks")
    question: Mapped["Question"] = relationship(back_populates="bookmarks")


class QuestionReport(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "question_reports"
    __table_args__ = (
        CheckConstraint(
            "status IN ('open', 'reviewing', 'resolved', 'dismissed')",
            name="ck_question_reports_status",
        ),
        Index("ix_question_reports_status_created", "status", "created_at"),
    )

    question_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("questions.id", ondelete="RESTRICT"), nullable=False
    )
    reporter_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    reason: Mapped[str] = mapped_column(String(80), nullable=False)
    details: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="open", server_default="open"
    )
    resolved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    question: Mapped["Question"] = relationship(back_populates="reports")
    reporter: Mapped["User"] = relationship(
        back_populates="question_reports",
        foreign_keys=[reporter_user_id],
    )


class TopicPerformance(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "topic_performance"
    __table_args__ = (
        CheckConstraint("sample_count >= 0", name="ck_topic_performance_sample"),
        CheckConstraint("correct_count >= 0", name="ck_topic_performance_correct"),
        CheckConstraint(
            "correct_count <= sample_count",
            name="ck_topic_performance_correct_le_sample",
        ),
        CheckConstraint(
            "accuracy IS NULL OR accuracy BETWEEN 0 AND 100",
            name="ck_topic_performance_accuracy",
        ),
        UniqueConstraint("user_id", "topic_id", name="uq_topic_performance_user_topic"),
        Index("ix_topic_performance_user_weak", "user_id", "is_weak"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    topic_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("topics.id", ondelete="RESTRICT"), nullable=False
    )
    sample_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    correct_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    accuracy: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    is_weak: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    user: Mapped["User"] = relationship(back_populates="topic_performance")
    topic: Mapped["Topic"] = relationship(back_populates="performance")

