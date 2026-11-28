"""Contract and performance sanity tests for provisional AY/Taiwo schemas and latency targets."""

import time
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from ilera_intelligence.api.dependencies.services import get_container
from ilera_intelligence.core.config import get_settings
from ilera_intelligence.core.security import mint_service_token
from ilera_intelligence.main import create_app


def test_openapi_schema_contains_all_expected_routes() -> None:
    get_container.cache_clear()
    app = create_app(get_settings())
    schema = app.openapi()
    paths = set(schema["paths"].keys())
    expected = {
        "/health/live",
        "/health/ready",
        "/metrics",
        "/api/v1/terminology/normalize",
        "/api/v1/diagnostics/match",
        "/api/v1/impact/calculate",
        "/api/v1/impact/aggregate",
        "/api/v1/documents/extract",
        "/api/v1/patients/summary",
    }
    assert expected.issubset(paths)


def test_diagnostic_match_latency_under_prd_target() -> None:
    """PRD §05: Matching response within 2 seconds locally for demo-size data."""
    get_container.cache_clear()
    client = TestClient(create_app(get_settings()))
    settings = get_settings()
    token = mint_service_token(
        settings=settings,
        actor_id="doc_perf",
        role="clinician",
        facility_id="facility_b",
        patient_ref="pat_perf",
        grant_id="grant_perf",
        scope=["intelligence:match"],
    )
    now = datetime.now(tz=UTC)
    records = [
        {
            "record_id": f"rec_perf_{i}",
            "patient_ref": "pat_perf",
            "source_facility_id": "facility_a",
            "source_facility_name": "Facility A",
            "test_name": "CBC" if i % 5 == 0 else "Lipid Profile",
            "specimen": "whole blood" if i % 5 == 0 else "serum",
            "issued_at": (now - timedelta(days=i + 1)).isoformat(),
            "record_status": "final",
            "verification_status": "verified",
        }
        for i in range(50)
    ]

    t0 = time.perf_counter()
    res = client.post(
        "/api/v1/diagnostics/match",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "request_id": "req_perf_1",
            "patient_ref": "pat_perf",
            "encounter_ref": "enc_perf_1",
            "requested_test": {"name": "Full Blood Count", "specimen": "whole blood"},
            "authorized_records": records,
        },
    )
    elapsed_s = time.perf_counter() - t0
    assert res.status_code == 200
    assert elapsed_s < 2.0
