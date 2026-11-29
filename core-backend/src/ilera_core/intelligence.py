"""Bounded HTTP bridge to the independent intelligence service."""

import httpx
import jwt

from ilera_core.config import Settings


class IntelligenceUnavailable(Exception):
    pass


class IntelligenceClient:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self.settings = settings
        self.client = httpx.Client(
            base_url=settings.intelligence_base_url.rstrip("/"),
            timeout=settings.intelligence_timeout_seconds,
            follow_redirects=False,
            transport=transport,
            limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
        )

    def close(self):
        self.client.close()

    def match(self, payload: dict, staff, grant, now: int):
        secret = self.settings.intelligence_jwt_secret
        if secret is None or len(secret.get_secret_value()) < 32:
            raise IntelligenceUnavailable("Intelligence service credentials are not configured.")
        token = jwt.encode(
            {
                "iss": self.settings.intelligence_jwt_issuer,
                "aud": self.settings.intelligence_jwt_audience,
                "sub": staff.staff_id,
                "actor_id": staff.staff_id,
                "role": "clinician",
                "facility_id": staff.facility_id,
                "patient_ref": payload["patient_ref"],
                "grant_id": grant["grant_id"],
                "scope": ["intelligence:match"],
                "purpose": "treatment",
                "iat": now,
                "exp": min(now + 60, grant["expires_at"]),
            },
            secret.get_secret_value(),
            algorithm="HS256",
        )
        try:
            with self.client.stream(
                "POST",
                "/api/v1/diagnostics/match",
                json=payload,
                headers={"Authorization": f"Bearer {token}"},
            ) as response:
                response.raise_for_status()
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > 2_000_000:
                        raise IntelligenceUnavailable("Intelligence response exceeded limit.")
                return bytes(body)
        except httpx.HTTPError as exc:
            raise IntelligenceUnavailable("Intelligence service unavailable.") from exc
