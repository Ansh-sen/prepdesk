from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_INSECURE_JWT_PLACEHOLDERS = {
    "change-this-secret-to-at-least-32-characters",
    "replace-with-a-random-secret-at-least-32-characters",
}
_INSECURE_DB_PLACEHOLDERS = ("replace-this-local-password",)


def _find_env_file() -> Path | None:
    candidates: list[Path] = [Path.cwd(), *Path(__file__).resolve().parents]
    for directory in candidates:
        env_path = directory / ".env"
        if env_path.is_file():
            return env_path
    return None


def _default_storage_dir() -> Path:
    env_file = _find_env_file()
    if env_file is not None:
        return env_file.parent / "storage"
    return Path.cwd() / "storage"


class Settings(BaseSettings):
    app_name: str = "Prepdesk API"
    api_v1_prefix: str = "/api/v1"
    database_url: str | None = None
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    jwt_secret: str | None = None
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    cookie_secure: bool = False
    csrf_cookie_secure: bool = False
    register_rate_limit_per_minute: int = 20
    login_rate_limit_per_minute: int = 10

    # Document ingestion and processing
    storage_dir: Path = _default_storage_dir()
    max_upload_size_mb: int = 25
    ocr_languages: str = "hin+eng"
    ocr_min_chars_per_page: int = 40
    ocr_render_dpi: int = 220
    processing_mode: str = "inline"

    model_config = SettingsConfigDict(
        env_file=_find_env_file(),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned:
            return None
        if cleaned.startswith("postgresql://"):
            return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
        return cleaned

    @field_validator("jwt_secret", mode="before")
    @classmethod
    def normalize_jwt_secret(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    @field_validator("storage_dir", mode="before")
    @classmethod
    def normalize_storage_dir(cls, value: str | Path | None) -> Path:
        if value is None or not str(value).strip():
            return _default_storage_dir()
        return Path(str(value).strip())

    @field_validator("processing_mode", mode="before")
    @classmethod
    def normalize_processing_mode(cls, value: str | None) -> str:
        cleaned = (value or "inline").strip().lower()
        if cleaned not in {"inline", "worker"}:
            raise ValueError("PROCESSING_MODE must be 'inline' or 'worker'.")
        return cleaned

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024


def require_database_url(settings: Settings | None = None) -> str:
    active = settings or get_settings()
    if not active.database_url:
        raise RuntimeError(
            "DATABASE_URL environment variable is required. Copy .env.example to .env and configure PostgreSQL."
        )
    if any(token in active.database_url for token in _INSECURE_DB_PLACEHOLDERS):
        raise RuntimeError(
            "DATABASE_URL still uses the placeholder password from .env.example. Set a real local password in .env."
        )
    return active.database_url


def require_jwt_secret(settings: Settings | None = None) -> str:
    active = settings or get_settings()
    secret = active.jwt_secret
    if not secret or len(secret) < 32 or secret in _INSECURE_JWT_PLACEHOLDERS:
        raise RuntimeError(
            "JWT_SECRET environment variable must be set to a random value of at least 32 characters."
        )
    return secret


def validate_runtime_settings(settings: Settings | None = None) -> Settings:
    active = settings or get_settings()
    require_database_url(active)
    require_jwt_secret(active)
    return active


@lru_cache
def get_settings() -> Settings:
    return Settings()
