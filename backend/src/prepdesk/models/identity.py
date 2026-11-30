import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from prepdesk.db.base import Base
from prepdesk.models.common import TimestampMixin, UUIDPrimaryKey


class User(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "email IS NOT NULL OR phone IS NOT NULL",
            name="ck_users_login_identifier",
        ),
        Index("ix_users_email", "email", unique=True, postgresql_where=text("email IS NOT NULL")),
        Index("ix_users_phone", "phone", unique=True, postgresql_where=text("phone IS NOT NULL")),
    )

    email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))

    profile: Mapped["Profile | None"] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
        uselist=False,
    )
    role_assignments: Mapped[list["RoleAssignment"]] = relationship(back_populates="user")
    uploaded_papers: Mapped[list["QuestionPaper"]] = relationship(
        back_populates="uploaded_by",
        foreign_keys="QuestionPaper.uploaded_by_user_id",
    )
    created_tests: Mapped[list["Test"]] = relationship(
        back_populates="created_by",
        foreign_keys="Test.created_by_user_id",
    )
    attempts: Mapped[list["Attempt"]] = relationship(back_populates="user")
    security_events: Mapped[list["SecurityEvent"]] = relationship(back_populates="user")
    bookmarks: Mapped[list["Bookmark"]] = relationship(back_populates="user")
    question_reports: Mapped[list["QuestionReport"]] = relationship(
        back_populates="reporter",
        foreign_keys="QuestionReport.reporter_user_id",
    )
    topic_performance: Mapped[list["TopicPerformance"]] = relationship(
        back_populates="user"
    )


class Profile(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint(
            "preferred_language IN ('hi', 'en')",
            name="ck_profiles_preferred_language",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    display_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    target_examination: Mapped[str | None] = mapped_column(String(120), nullable=True)
    profile_picture_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    preferred_language: Mapped[str] = mapped_column(
        String(2), nullable=False, default="hi", server_default="hi"
    )

    user: Mapped[User] = relationship(back_populates="profile")


class Institution(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "institutions"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))

    role_assignments: Mapped[list["RoleAssignment"]] = relationship(
        back_populates="institution"
    )
    papers: Mapped[list["QuestionPaper"]] = relationship(back_populates="institution")
    tests: Mapped[list["Test"]] = relationship(back_populates="institution")


class Role(UUIDPrimaryKey, Base):
    __tablename__ = "roles"
    __table_args__ = (
        CheckConstraint(
            "scope IN ('platform', 'institution')",
            name="ck_roles_scope",
        ),
        UniqueConstraint("code", name="uq_roles_code"),
        UniqueConstraint("id", "scope", name="uq_roles_id_scope"),
    )

    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    scope: Mapped[str] = mapped_column(String(20), nullable=False)

    assignments: Mapped[list["RoleAssignment"]] = relationship(back_populates="role")


class RoleAssignment(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "role_assignments"
    __table_args__ = (
        CheckConstraint(
            "(scope = 'platform' AND institution_id IS NULL) OR "
            "(scope = 'institution' AND institution_id IS NOT NULL)",
            name="ck_role_assignments_scope",
        ),
        ForeignKeyConstraint(
            ["role_id", "scope"],
            ["roles.id", "roles.scope"],
            name="fk_role_assignments_role_scope",
            ondelete="RESTRICT",
        ),
        Index(
            "uq_role_assignments_global",
            "user_id",
            "role_id",
            unique=True,
            sqlite_where=text("institution_id IS NULL"),
            postgresql_where=text("institution_id IS NULL"),
        ),
        Index(
            "uq_role_assignments_institution",
            "user_id",
            "role_id",
            "institution_id",
            unique=True,
            sqlite_where=text("institution_id IS NOT NULL"),
            postgresql_where=text("institution_id IS NOT NULL"),
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    role_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), nullable=False
    )
    institution_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=True,
    )
    scope: Mapped[str] = mapped_column(String(20), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))

    user: Mapped[User] = relationship(back_populates="role_assignments")
    role: Mapped[Role] = relationship(back_populates="assignments")
    institution: Mapped[Institution | None] = relationship(
        back_populates="role_assignments"
    )


class RefreshToken(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "refresh_tokens"
    __table_args__ = (
        Index("ix_refresh_tokens_user_active", "user_id", "revoked_at"),
        Index("ix_refresh_tokens_family", "family_id"),
        UniqueConstraint("token_hash", name="uq_refresh_tokens_hash"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    family_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    replaced_by_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)


class PasswordResetToken(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "password_reset_tokens"
    __table_args__ = (
        Index("ix_password_reset_tokens_user", "user_id"),
        UniqueConstraint("token_hash", name="uq_password_reset_tokens_hash"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class EmailVerificationToken(UUIDPrimaryKey, TimestampMixin, Base):
    __tablename__ = "email_verification_tokens"
    __table_args__ = (
        Index("ix_email_verification_tokens_user", "user_id"),
        UniqueConstraint("token_hash", name="uq_email_verification_tokens_hash"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

