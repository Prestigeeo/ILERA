"""End-to-end integration test simulating Hackathon Scenario 1 & clinically necessary repeat."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from ilera_intelligence.api.dependencies.services import get_container
from ilera_intelligence.core.config import get_settings
from ilera_intelligence.core.security import mint_service_token
from ilera_intelligence.main import create_app


def test_end_to_end_scenario_1_and_necessary_repeat() -> None:
    get_container.cache_clear()
    container = get_container()
    container.impact_calculator.reset()
    client = TestClient(create_app(get_settings()))
    settings = get_settings()

    clinician_token = mint_service_token(
        settings=settings,
        actor_id="clinician_b_01",
        role="clinician",
        facility_id="facility_b",
        patient_ref="pat_demo_001",
        grant_id="grant_demo_10min",
        scope=["intelligence:match", "impact:write", "impact:read", "summary:read"],
    )
    headers = {"Authorization": f"Bearer {clinician_token}"}
    now = datetime.now(tz=UTC)

    # 1. Health probes ready
    assert client.get("/health/live").status_code == 200
    assert client.get("/health/ready").json()["status"] == "ready"

    # 2. Facility B clinician requests "Full Blood Count" while Facility A recorded "CBC" 9 days ago
    match_res = client.post(
        "/api/v1/diagnostics/match",
        headers=headers,
        json={
            "request_id": "req_e2e_1",
            "patient_ref": "pat_demo_001",
            "encounter_ref": "enc_b_001",
            "facility_ref": "facility_b",
            "requested_test": {
                "name": "Full Blood Count",
                "specimen": "whole blood",
                "clinical_indication": None,
            },
            "authorized_records": [
                {
                    "record_id": "rep_a_004",
                    "patient_ref": "pat_demo_001",
                    "source_facility_id": "facility_a",
                    "source_facility_name": "Facility A General (Synthetic)",
                    "test_name": "CBC",
                    "specimen": "whole blood",
                    "result_value": "13.4",
                    "result_unit": "g/dL",
                    "issued_at": (now - timedelta(days=9)).isoformat(),
                    "record_status": "final",
                    "verification_status": "verified",
                }
            ],
        },
    )
    assert match_res.status_code == 200
    match_body = match_res.json()
    assert match_body["status"] == "REVIEW_REQUIRED"
    assert match_body["clinical_review_required"] is True
    assert match_body["candidates"][0]["record_id"] == "rep_a_004"
    assert match_body["candidates"][0]["normalized_test_name"] == "Complete Blood Count"

    # 3. Clinician accepts historical FBC -> confirmed avoided repeat test
    dec1 = client.post(
        "/api/v1/impact/calculate",
        headers=headers,
        json={
            "decision_event_id": "dec_e2e_1",
            "encounter_ref": "enc_b_001",
            "order_ref": "ord_b_001",
            "facility_ref": "facility_b",
            "clinician_ref": "clinician_b_01",
            "test_name": "Full Blood Count",
            "reviewed_record_ref": "rep_a_004",
            "outcome": "REUSED_PRIOR_RESULT",
            "reason": "Verified CBC from Facility A clinically sufficient",
            "otherwise_planned": True,
            "repeat_order_performed": False,
            "decision_timestamp": now.isoformat(),
        },
    )
    assert dec1.status_code == 200
    assert dec1.json()["counted_as_avoided_repeat"] is True

    # 4. Clinically necessary repeat for Malaria Parasite Microscopy adds zero savings
    dec2 = client.post(
        "/api/v1/impact/calculate",
        headers=headers,
        json={
            "decision_event_id": "dec_e2e_2",
            "encounter_ref": "enc_b_001",
            "order_ref": "ord_b_002",
            "facility_ref": "facility_b",
            "clinician_ref": "clinician_b_01",
            "test_name": "Malaria Parasite Microscopy",
            "outcome": "REPEAT_CLINICALLY_NECESSARY",
            "reason": "New fever onset requires fresh microscopy",
            "otherwise_planned": True,
            "repeat_order_performed": True,
            "decision_timestamp": now.isoformat(),
        },
    )
    assert dec2.status_code == 200
    assert dec2.json()["counted_as_avoided_repeat"] is False

    # 5. Aggregate impact verifies 1 avoided, 1 necessary repeat, 116 g CO2e
    agg = client.get("/api/v1/impact/aggregate?facility_ref=facility_b", headers=headers)
    assert agg.status_code == 200
    agg_body = agg.json()
    assert agg_body["avoided_repeat_tests"]["value"] == 1
    assert agg_body["clinically_necessary_repeats"]["value"] == 1
    assert agg_body["estimated_co2e_avoided_grams"]["value"] == 116.0
    assert agg_body["estimated_waste_mass_avoided_grams"]["classification"] == "Unavailable"
