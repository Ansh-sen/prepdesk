import hashlib
import shutil
import uuid
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

import pymupdf

from prepdesk.core.config import Settings, get_settings

ALLOWED_PDF_MIME_TYPES = {
    "application/pdf",
    "application/x-pdf",
    "application/octet-stream",
    "binary/octet-stream",
}


class DocumentUploadError(ValueError):
    """Raised when an uploaded PDF fails validation."""


@dataclass(slots=True)
class ValidatedPdf:
    filename: str
    mime_type: str
    size_bytes: int
    sha256: str
    page_count: int
    content: bytes


def sanitize_filename(raw_name: str | None) -> str:
    if not raw_name:
        return "document.pdf"
    base = raw_name.replace("\\", "/").split("/")[-1]
    cleaned = "".join(ch for ch in base if ord(ch) >= 32 and ch not in '<>:"/|?*')
    cleaned = cleaned.strip().strip(".")
    if not cleaned:
        return "document.pdf"
    if not cleaned.lower().endswith(".pdf"):
        cleaned = f"{cleaned}.pdf"
    return cleaned[:255]


def validate_pdf_upload(
    content: bytes,
    filename: str | None,
    content_type: str | None,
    settings: Settings | None = None,
) -> ValidatedPdf:
    active = settings or get_settings()
    safe_name = sanitize_filename(filename)

    normalized_mime = (content_type or "application/pdf").split(";")[0].strip().lower()
    if normalized_mime and normalized_mime not in ALLOWED_PDF_MIME_TYPES:
        raise DocumentUploadError("Only PDF files are supported.")

    if filename and not filename.lower().strip().endswith(".pdf") and normalized_mime != "application/pdf":
        raise DocumentUploadError("Uploaded file must have a .pdf extension.")

    size_bytes = len(content)
    if size_bytes == 0:
        raise DocumentUploadError("Uploaded PDF file is empty.")
    if size_bytes > active.max_upload_bytes:
        raise DocumentUploadError(
            f"PDF exceeds the maximum upload limit of {active.max_upload_size_mb} MB."
        )

    header_slice = content[:1024].lstrip(b"\xef\xbb\xbf\r\n\t ")
    if not header_slice.startswith(b"%PDF-"):
        raise DocumentUploadError("Invalid PDF file: missing %PDF header signature.")

    try:
        doc = pymupdf.open(stream=content, filetype="pdf")
    except Exception as error:
        raise DocumentUploadError("Corrupted or unreadable PDF file.") from error

    try:
        if doc.is_encrypted and not doc.authenticate(""):
            raise DocumentUploadError("Password-protected PDFs are not supported yet.")
        page_count = doc.page_count
        if page_count < 1:
            raise DocumentUploadError("PDF must contain at least one page.")
    finally:
        doc.close()

    digest = hashlib.sha256(content).hexdigest()
    return ValidatedPdf(
        filename=safe_name,
        mime_type="application/pdf",
        size_bytes=size_bytes,
        sha256=digest,
        page_count=page_count,
        content=content,
    )


class PrivateDocumentStorage:
    """Private filesystem storage keyed strictly by server-generated UUIDs."""

    def __init__(self, root_dir: Path | None = None) -> None:
        base = root_dir if root_dir is not None else get_settings().storage_dir
        self.root = base.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def resolve_key(self, storage_key: str) -> Path:
        if not storage_key or storage_key.startswith(("/", "\\")):
            raise DocumentUploadError("Invalid storage key.")
        parts = PurePosixPath(storage_key.replace("\\", "/")).parts
        if any(part in {"", ".", ".."} for part in parts):
            raise DocumentUploadError("Path traversal detected in storage key.")
        target = (self.root / Path(*parts)).resolve()
        if not target.is_relative_to(self.root):
            raise DocumentUploadError("Resolved storage path escapes private root.")
        return target

    def save_pdf(self, paper_id: uuid.UUID, content: bytes) -> str:
        storage_key = f"documents/{paper_id}/source.pdf"
        path = self.resolve_key(storage_key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        return storage_key

    def save_asset_png(self, paper_id: uuid.UUID, asset_id: str, png_bytes: bytes) -> str:
        safe_asset = "".join(ch for ch in asset_id if ch.isalnum() or ch in "-_")
        if not safe_asset:
            raise DocumentUploadError("Invalid asset identifier.")
        storage_key = f"documents/{paper_id}/assets/{safe_asset}.png"
        path = self.resolve_key(storage_key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(png_bytes)
        return storage_key

    def open_path(self, storage_key: str) -> Path:
        path = self.resolve_key(storage_key)
        if not path.is_file():
            raise FileNotFoundError(f"Stored file is missing for key {storage_key}")
        return path

    def read_bytes(self, storage_key: str) -> bytes:
        return self.open_path(storage_key).read_bytes()

    def delete_document_dir(self, paper_id: uuid.UUID) -> None:
        storage_key = f"documents/{paper_id}/source.pdf"
        doc_dir = self.resolve_key(storage_key).parent
        if doc_dir.exists() and doc_dir.is_dir() and doc_dir.is_relative_to(self.root):
            shutil.rmtree(doc_dir, ignore_errors=True)

    def clear_assets(self, paper_id: uuid.UUID) -> None:
        assets_dir = (self.resolve_key(f"documents/{paper_id}/source.pdf").parent / "assets").resolve()
        if assets_dir.exists() and assets_dir.is_dir() and assets_dir.is_relative_to(self.root):
            shutil.rmtree(assets_dir, ignore_errors=True)
