"""PHI-safe structured JSON logging utilities."""

from __future__ import annotations

import contextvars
import json
import logging
import re
from datetime import UTC, datetime
from typing import Any

correlation_id_var: contextvars.ContextVar[str] = contextvars.ContextVar("correlation_id", default="-")

_SENSITIVE_KEY_FRAGMENTS = (
    "patient_name",
    "dob",
    "date_of_birth",
    "result_value",
    "value",
    "clinical_text",
    "raw_text",
    "extracted_text",
    "authorization",
    "token",
    "secret",
    "password",
    "jwt",
    "observations",
    "records",
    "indication",
)

_JWT_PATTERN = re.compile(r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")


def sanitize_log_value(key: str, value: Any) -> Any:
    """Redact potentially sensitive clinical or credential fields from structured logs."""
    lower_key = key.lower()
    if any(frag in lower_key for frag in _SENSITIVE_KEY_FRAGMENTS):
        return "[REDACTED]"
    if isinstance(value, str):
        return _JWT_PATTERN.sub("[REDACTED_JWT]", value)
    if isinstance(value, dict):
        return {str(k): sanitize_log_value(str(k), v) for k, v in value.items()}
    if isinstance(value, list):
        return f"[LIST len={len(value)}]"
    return value


class JsonFormatter(logging.Formatter):
    """Structured JSON formatter that strips PHI and secrets."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "correlation_id": correlation_id_var.get(),
            "message": _JWT_PATTERN.sub("[REDACTED_JWT]", record.getMessage()),
        }
        extra = getattr(record, "extra_fields", None)
        if isinstance(extra, dict):
            for key, value in extra.items():
                payload[key] = sanitize_log_value(key, value)
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Configure root logger with PHI-safe JSON output."""
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root.handlers = [handler]


def get_logger(name: str) -> logging.Logger:
    """Return named logger."""
    return logging.getLogger(name)
