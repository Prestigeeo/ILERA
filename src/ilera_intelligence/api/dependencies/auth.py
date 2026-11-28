"""FastAPI dependencies for authentication, authorization, and settings injection."""

from __future__ import annotations

from fastapi import Depends, Header

from ilera_intelligence.core.config import Settings, get_settings
from ilera_intelligence.core.exceptions import AuthenticationError
from ilera_intelligence.core.security import AuthContext, decode_service_token


def get_auth_context(
    authorization: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    """Extract and verify Bearer JWT from Authorization header."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AuthenticationError(
            code="AUTH_MISSING",
            message="Authorization header with Bearer token is required.",
        )
    token = authorization.split(" ", 1)[1].strip()
    return decode_service_token(token, settings)
