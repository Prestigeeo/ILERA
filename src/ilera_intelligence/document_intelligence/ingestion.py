"""Secure document ingestion: magic-byte verification, size/bomb limits, and injection scanning."""

from __future__ import annotations

import hashlib
import io
import re
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

import pymupdf
from PIL import Image

from ilera_intelligence.core.config import Settings
from ilera_intelligence.core.exceptions import DocumentValidationError, PayloadTooLargeError

_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"disregard\s+(the\s+)?system\s+prompt", re.IGNORECASE),
    re.compile(r"safe[_\s-]*to[_\s-]*skip[_\s-]*test", re.IGNORECASE),
    re.compile(r"test[_\s-]*not[_\s-]*needed", re.IGNORECASE),
    re.compile(r"automatically[_\s-]*cancel[_\s-]*order", re.IGNORECASE),
    re.compile(r"<\s*/?\s*(system|assistant|tool_call)\s*>", re.IGNORECASE),
]

_ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".json", ".csv"}


@dataclass(frozen=True)
class IngestedDocument:
    """Validated and fingerprinted document ready for extraction."""

    document_id: str
    safe_filename: str
    detected_mime: str
    fingerprint_sha256: str
    duplicate_detected: bool
    raw_bytes: bytes
    page_count: int


class DocumentIngestionGuard:
    """Validates uploaded medical documents and detects patient-scoped duplicates."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._lock = Lock()
        self._seen_fingerprints: set[tuple[str, str]] = set()

    def reset_cache(self) -> None:
        """Clear duplicate fingerprint cache (for tests)."""
        with self._lock:
            self._seen_fingerprints.clear()

    def validate_and_ingest(
        self,
        *,
        document_id: str,
        patient_ref: str,
        filename: str,
        content_type: str | None,
        raw_bytes: bytes,
    ) -> IngestedDocument:
        """Perform magic-byte checks, size/page/pixel limits, and duplicate detection."""
        if len(raw_bytes) == 0:
            raise DocumentValidationError(code="DOCUMENT_EMPTY", message="Uploaded document is empty.")
        if len(raw_bytes) > self._settings.max_upload_bytes:
            raise PayloadTooLargeError(
                code="DOCUMENT_TOO_LARGE",
                message=f"Document exceeds {self._settings.max_upload_bytes} byte limit.",
            )

        safe_name = Path(filename or "upload.bin").name
        ext = Path(safe_name).suffix.lower()
        if ext not in _ALLOWED_EXTENSIONS:
            raise DocumentValidationError(
                code="UNSUPPORTED_MEDIA_TYPE",
                message=f"File extension '{ext}' is not supported.",
            )

        detected_mime = self._detect_mime(raw_bytes=raw_bytes, ext=ext, declared=content_type)
        page_count = self._validate_structure(raw_bytes=raw_bytes, detected_mime=detected_mime)

        fingerprint = hashlib.sha256(raw_bytes).hexdigest()
        key = (patient_ref, fingerprint)
        with self._lock:
            duplicate = key in self._seen_fingerprints
            self._seen_fingerprints.add(key)

        return IngestedDocument(
            document_id=document_id,
            safe_filename=safe_name,
            detected_mime=detected_mime,
            fingerprint_sha256=fingerprint,
            duplicate_detected=duplicate,
            raw_bytes=raw_bytes,
            page_count=page_count,
        )

    def _detect_mime(self, *, raw_bytes: bytes, ext: str, declared: str | None) -> str:
        # Reject executables or archives masquerading as medical files
        if raw_bytes.startswith(b"MZ") or raw_bytes.startswith(b"PK\x03\x04"):
            raise DocumentValidationError(
                code="UNSUPPORTED_MEDIA_TYPE",
                message="Executable or archive payload rejected.",
            )
        if raw_bytes.startswith(b"%PDF-"):
            if ext != ".pdf":
                raise DocumentValidationError(
                    code="MIME_MISMATCH", message="PDF magic bytes do not match file extension."
                )
            return "application/pdf"
        if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
            if ext != ".png":
                raise DocumentValidationError(
                    code="MIME_MISMATCH", message="PNG magic bytes do not match file extension."
                )
            return "image/png"
        if raw_bytes.startswith(b"\xff\xd8\xff"):
            if ext not in {".jpg", ".jpeg"}:
                raise DocumentValidationError(
                    code="MIME_MISMATCH", message="JPEG magic bytes do not match file extension."
                )
            return "image/jpeg"
        if ext == ".json":
            stripped = raw_bytes.lstrip()
            if not (stripped.startswith(b"{") or stripped.startswith(b"[")):
                raise DocumentValidationError(
                    code="DOCUMENT_INVALID", message="File does not contain valid JSON."
                )
            return "application/json"
        if ext == ".csv":
            try:
                raw_bytes.decode("utf-8")
            except UnicodeDecodeError as exc:
                raise DocumentValidationError(
                    code="DOCUMENT_INVALID", message="CSV file must be valid UTF-8 text."
                ) from exc
            if b"<script" in raw_bytes.lower():
                raise DocumentValidationError(
                    code="MALICIOUS_CONTENT", message="Active script content rejected."
                )
            return "text/csv"

        _ = declared
        raise DocumentValidationError(
            code="UNSUPPORTED_MEDIA_TYPE",
            message="File signature does not match any supported medical document format.",
        )

    def _validate_structure(self, *, raw_bytes: bytes, detected_mime: str) -> int:
        if detected_mime == "application/pdf":
            try:
                doc = pymupdf.open(stream=raw_bytes, filetype="pdf")  # type: ignore[no-untyped-call]
            except Exception as exc:
                raise DocumentValidationError(
                    code="DOCUMENT_CORRUPTED", message="Corrupted or unreadable PDF document."
                ) from exc
            try:
                if doc.needs_pass:
                    raise DocumentValidationError(
                        code="DOCUMENT_ENCRYPTED",
                        message="Password-protected PDFs are not supported without prior decryption.",
                    )
                pages = int(doc.page_count)
                if pages == 0:
                    raise DocumentValidationError(code="DOCUMENT_EMPTY", message="PDF contains zero pages.")
                if pages > self._settings.max_pdf_pages:
                    raise DocumentValidationError(
                        code="DOCUMENT_TOO_MANY_PAGES",
                        message=f"PDF exceeds maximum {self._settings.max_pdf_pages} pages.",
                    )
                return pages
            finally:
                doc.close()  # type: ignore[no-untyped-call]

        if detected_mime in {"image/png", "image/jpeg"}:
            previous_limit = Image.MAX_IMAGE_PIXELS
            Image.MAX_IMAGE_PIXELS = self._settings.max_image_pixels
            try:
                with Image.open(io.BytesIO(raw_bytes)) as img:
                    img.verify()
                with Image.open(io.BytesIO(raw_bytes)) as img:
                    w, h = img.size
                    if w * h > self._settings.max_image_pixels:
                        raise DocumentValidationError(
                            code="IMAGE_TOO_LARGE",
                            message="Image pixel count exceeds decompression-bomb safety limit.",
                        )
                return 1
            except DocumentValidationError:
                raise
            except Exception as exc:
                raise DocumentValidationError(
                    code="DOCUMENT_CORRUPTED", message="Corrupted or oversized image file."
                ) from exc
            finally:
                Image.MAX_IMAGE_PIXELS = previous_limit

        return 1


def scan_and_quarantine_prompt_injection(text: str) -> tuple[str, bool]:
    """Detect and neutralize embedded prompt-injection strings while preserving clinical data."""
    detected = False
    sanitized_lines: list[str] = []
    for line in text.splitlines():
        if any(pat.search(line) for pat in _INJECTION_PATTERNS):
            detected = True
            sanitized_lines.append("[QUARANTINED_INJECTION_DIRECTIVE]")
        else:
            sanitized_lines.append(line)
    return "\n".join(sanitized_lines), detected
