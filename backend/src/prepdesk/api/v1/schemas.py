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


class ProfileResponse(BaseModel):
    id: UUID
    full_name: str | None
    email: str
    preferred_language: str
    target_examination: str | None
    profile_picture_url: str | None
    roles: list[str]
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
