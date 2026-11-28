"""Service-to-service JWT authentication and patient-scope authorization."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any, Literal

import jwt
from pydantic import BaseModel, Field

from ilera_intelligence.core.config import Settings
from ilera_intelligence.core.exceptions import AuthenticationError, AuthorizationError

StaffRole = Literal["clinician", "lab_staff", "facility_admin", "registration_clerk", "system_service"]


class AuthContext(BaseModel):
    """Verified security context extracted from backend-issued service JWT."""

    actor_id: str = Field(min_length=1)
    role: StaffRole
    facility_id: str = Field(min_length=1)
    patient_ref: str | None = None
    grant_id: str | None = None
    scope: list[str] = Field(default_factory=list)
    purpose: str = "treatment"
    issued_at: datetime
    expires_at: datetime


def decode_service_token(token: str, settings: Settings) -> AuthContext:
    """Validate JWT signature, issuer, audience, and expiration with zero leeway."""
    if not token:
        raise AuthenticationError(code="AUTH_MISSING", message="Missing bearer token.")
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            audience=settings.jwt_audience,
            leeway=0,
            options={"require": ["exp", "iat", "iss", "aud", "sub", "actor_id", "role", "facility_id"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError(code="TOKEN_EXPIRED", message="Service token has expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise AuthenticationError(code="TOKEN_INVALID", message="Invalid service token.") from exc

    try:
        return AuthContext(
            actor_id=str(payload["actor_id"]),
            role=payload["role"],
            facility_id=str(payload["facility_id"]),
            patient_ref=payload.get("patient_ref"),
            grant_id=payload.get("grant_id"),
            scope=list(payload.get("scope", [])),
            purpose=str(payload.get("purpose", "treatment")),
            issued_at=datetime.fromtimestamp(int(payload["iat"]), tz=UTC),
            expires_at=datetime.fromtimestamp(int(payload["exp"]), tz=UTC),
        )
    except Exception as exc:
        raise AuthenticationError(
            code="TOKEN_INVALID", message="Malformed security claims in service token."
        ) from exc


def enforce_clinical_access(
    auth: AuthContext,
    *,
    allowed_roles: set[str],
    required_scope: str,
    requested_patient_ref: str | None = None,
    require_grant: bool = True,
) -> None:
    """Enforce role, scope, active grant, and patient-level scope boundaries."""
    if auth.role not in allowed_roles:
        raise AuthorizationError(
            code="ROLE_FORBIDDEN",
            message=f"Role '{auth.role}' is not permitted for this clinical endpoint.",
        )
    if required_scope not in auth.scope:
        raise AuthorizationError(
            code="INSUFFICIENT_SCOPE",
            message=f"Token is missing required scope '{required_scope}'.",
        )
    if require_grant and not auth.grant_id:
        raise AuthorizationError(
            code="GRANT_REQUIRED",
            message="Active patient consent grant_id is required.",
        )
    if requested_patient_ref is not None and (
        not auth.patient_ref or auth.patient_ref != requested_patient_ref
    ):
        raise AuthorizationError(
            code="PATIENT_SCOPE_MISMATCH",
            message="Requested patient_ref does not match authorized token scope.",
        )


def mint_service_token(
    *,
    settings: Settings,
    actor_id: str,
    role: StaffRole,
    facility_id: str,
    scope: list[str],
    patient_ref: str | None = None,
    grant_id: str | None = None,
    purpose: str = "treatment",
    ttl_seconds: int = 600,
) -> str:
    """Create a signed service JWT for local demos and automated testing."""
    now = datetime.now(tz=UTC)
    payload: dict[str, Any] = {
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "sub": actor_id,
        "actor_id": actor_id,
        "role": role,
        "facility_id": facility_id,
        "patient_ref": patient_ref,
        "grant_id": grant_id,
        "scope": scope,
        "purpose": purpose,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl_seconds)).timestamp()),
    }
    return str(jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm))
