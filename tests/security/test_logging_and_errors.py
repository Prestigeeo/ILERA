"""Security tests verifying logs and error responses never leak PHI, JWTs, or tracebacks."""

import logging

from fastapi.testclient import TestClient

from ilera_intelligence.api.dependencies.services import get_container
from ilera_intelligence.core.config import get_settings
from ilera_intelligence.core.logging import sanitize_log_value
from ilera_intelligence.core.security import mint_service_token
from ilera_intelligence.main import create_app


def test_sanitize_log_value_redacts_phi_and_jwts() -> None:
    settings = get_settings()
    jwt_str = mint_service_token(
        settings=settings,
        actor_id="doc_1",
        role="clinician",
        facility_id="fac_a",
        scope=["intelligence:match"],
    )
    assert sanitize_log_value("patient_name", "Ada Lovelace") == "[REDACTED]"
    assert sanitize_log_value("result_value", "13.4 g/dL") == "[REDACTED]"
    assert "[REDACTED_JWT]" in sanitize_log_value("note", f"Bearer {jwt_str}")


def test_error_response_excludes_stack_traces_and_includes_correlation_id(caplog) -> None:  # type: ignore[no-untyped-def]
    get_container.cache_clear()
    client = TestClient(create_app(get_settings()))
    with caplog.at_level(logging.INFO):
        res = client.post(
            "/api/v1/diagnostics/match",
            headers={"X-Correlation-ID": "corr_test_sec_1"},
            json={"bad": "payload"},
        )
    assert res.status_code == 401
    body = res.json()
    assert body["error"]["correlation_id"] == "corr_test_sec_1"
    assert "Traceback" not in res.text
