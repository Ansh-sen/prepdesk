import uuid

from sqlalchemy import (
    Boolean,
    ForeignKey,
    Index,
    String,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from prepdesk.db.base import Base
from prepdesk.models.common import TimestampMixin, UUIDPrimaryKey


class Exam(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "exams"

    code: Mapped[str] = mapped_column(String(60), nullable=False, unique=True)
    name_hi: Mapped[str] = mapped_column(String(200), nullable=False)
    name_en: Mapped[str] = mapped_column(String(200), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))

    papers: Mapped[list["QuestionPaper"]] = relationship(back_populates="exam")


class Subject(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "subjects"

    code: Mapped[str] = mapped_column(String(60), nullable=False, unique=True)
    name_hi: Mapped[str] = mapped_column(String(160), nullable=False)
    name_en: Mapped[str] = mapped_column(String(160), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))

    topics: Mapped[list["Topic"]] = relationship(
        back_populates="subject",
        cascade="all, delete-orphan",
    )


class Topic(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "topics"
    __table_args__ = (
        Index("ix_topics_subject_id", "subject_id"),
    )

    subject_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("subjects.id", ondelete="RESTRICT"),
        nullable=False,
    )
    parent_topic_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("topics.id", ondelete="SET NULL"),
        nullable=True,
    )
    code: Mapped[str] = mapped_column(String(60), nullable=False)
    name_hi: Mapped[str] = mapped_column(String(160), nullable=False)
    name_en: Mapped[str] = mapped_column(String(160), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))

    subject: Mapped[Subject] = relationship(back_populates="topics")
    parent: Mapped["Topic | None"] = relationship(
        remote_side="Topic.id",
        back_populates="children",
    )
    children: Mapped[list["Topic"]] = relationship(back_populates="parent")
    question_links: Mapped[list["QuestionTopic"]] = relationship(back_populates="topic")
    performance: Mapped[list["TopicPerformance"]] = relationship(
        back_populates="topic"
    )

