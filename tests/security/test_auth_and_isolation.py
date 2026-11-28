"""Security tests for JWT authentication, role boundaries, and patient-level isolation."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from ilera_intelligence.api.dependencies.services import get_container
from ilera_intelligence.core.config import get_settings
from ilera_intelligence.core.security import mint_service_token
from ilera_intelligence.main import create_app


def _client() -> TestClient:
    get_container.cache_clear()
    return TestClient(create_app(get_settings()))


def test_missing_and_expired_tokens_rejected_with_401() -> None:
    client = _client()
    settings = get_settings()

    r_missing = client.post(
        "/api/v1/terminology/normalize",
        json={"request_id": "1", "test_name": "FBC"},
    )
    assert r_missing.status_code == 401

    expired_token = mint_service_token(
        settings=settings,
        actor_id="doc_1",
        role="clinician",
        facility_id="facility_b",
        scope=["intelligence:match"],
        ttl_seconds=-10,
    )
    r_exp = client.post(
        "/api/v1/terminology/normalize",
        headers={"Authorization": f"Bearer {expired_token}"},
        json={"request_id": "1", "test_name": "FBC"},
    )
    assert r_exp.status_code == 401
    assert r_exp.json()["error"]["code"] == "TOKEN_EXPIRED"


def test_registration_clerk_blocked_from_clinical_endpoints() -> None:
    client = _client()
    settings = get_settings()
    clerk_token = mint_service_token(
        settings=settings,
        actor_id="clerk_1",
        role="registration_clerk",
        facility_id="facility_b",
        patient_ref="pat_1",
        grant_id="grant_1",
        scope=["intelligence:match", "summary:read"],
    )
    res = client.post(
        "/api/v1/diagnostics/match",
        headers={"Authorization": f"Bearer {clerk_token}"},
        json={
            "request_id": "m1",
            "patient_ref": "pat_1",
            "encounter_ref": "enc_1",
            "requested_test": {"name": "FBC"},
            "authorized_records": [],
        },
    )
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "ROLE_FORBIDDEN"


def test_cross_patient_request_rejected_and_foreign_records_never_returned() -> None:
    client = _client()
    settings = get_settings()
    token = mint_service_token(
        settings=settings,
        actor_id="doc_1",
        role="clinician",
        facility_id="facility_b",
        patient_ref="pat_A",
        grant_id="grant_A",
        scope=["intelligence:match"],
    )
    # 1. Requesting pat_B using pat_A token -> 403
    r_mismatch = client.post(
        "/api/v1/diagnostics/match",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "request_id": "m2",
            "patient_ref": "pat_B",
            "encounter_ref": "enc_1",
            "requested_test": {"name": "FBC"},
            "authorized_records": [],
        },
    )
    assert r_mismatch.status_code == 403
    assert r_mismatch.json()["error"]["code"] == "PATIENT_SCOPE_MISMATCH"

    # 2. Foreign patient record slipped into pat_A payload -> silently stripped, zero leakage
    now = datetime.now(tz=UTC)
    r_leak = client.post(
        "/api/v1/diagnostics/match",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "request_id": "m3",
            "patient_ref": "pat_A",
            "encounter_ref": "enc_1",
            "requested_test": {"name": "FBC", "specimen": "whole blood"},
            "authorized_records": [
                {
                    "record_id": "rec_foreign_B",
                    "patient_ref": "pat_B",
                    "source_facility_id": "facility_a",
                    "source_facility_name": "Facility A",
                    "test_name": "Complete Blood Count",
                    "specimen": "whole blood",
                    "issued_at": (now - timedelta(days=2)).isoformat(),
                }
            ],
        },
    )
    assert r_leak.status_code == 200
    body = r_leak.json()
    assert body["candidates"] == []
    assert body["excluded_records"] == []
    assert body["status"] == "NO_MATCH_IN_AUTHORIZED_RECORDS"
