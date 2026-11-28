"""Executable end-to-end synthetic demonstration script for ILERA Intelligence Service."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from ilera_intelligence.api.dependencies.services import get_container
from ilera_intelligence.core.config import get_settings
from ilera_intelligence.core.security import mint_service_token
from ilera_intelligence.main import create_app


def run_demo() -> None:
    get_container.cache_clear()
    settings = get_settings()
    app = create_app(settings)
    client = TestClient(app)

    patient_ref = "pat_syn_demo_001"
    now = datetime.now(tz=UTC)

    clerk_token = mint_service_token(
        settings=settings,
        actor_id="clerk_b_01",
        role="registration_clerk",
        facility_id="facility_b",
        patient_ref=patient_ref,
        grant_id="grant_demo_01",
        scope=["intelligence:match"],
    )
    clinician_token = mint_service_token(
        settings=settings,
        actor_id="clinician_b_01",
        role="clinician",
        facility_id="facility_b",
        patient_ref=patient_ref,
        grant_id="grant_demo_01",
        scope=["intelligence:match", "impact:write", "impact:read", "summary:read"],
    )

    print("1) Checking registration clerk isolation (must return 403)...")
    clerk_resp = client.post(
        "/api/v1/diagnostics/match",
        headers={"Authorization": f"Bearer {clerk_token}"},
        json={
            "request_id": "demo_clerk_1",
            "patient_ref": patient_ref,
            "encounter_ref": "enc_b_01",
            "requested_test": {"name": "Full Blood Count"},
            "authorized_records": [],
        },
    )
    print(f"   Status: {clerk_resp.status_code} ({clerk_resp.json()['error']['code']})")

    print("2) Matching Facility B order 'Full Blood Count' against Facility A 'CBC'...")
    match_resp = client.post(
        "/api/v1/diagnostics/match",
        headers={"Authorization": f"Bearer {clinician_token}"},
        json={
            "request_id": "demo_match_1",
            "patient_ref": patient_ref,
            "encounter_ref": "enc_b_01",
            "facility_ref": "facility_b",
            "requested_test": {"name": "Full Blood Count", "specimen": "whole blood"},
            "authorized_records": [
                {
                    "record_id": "rep_fac_a_004",
                    "patient_ref": patient_ref,
                    "source_facility_id": "facility_a",
                    "source_facility_name": "Ikeja Community Health Center (Synthetic)",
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
    print(json.dumps(match_resp.json(), indent=2))

    print("3) Recording clinician decision: REUSED_PRIOR_RESULT (otherwise_planned=True)...")
    dec1 = client.post(
        "/api/v1/impact/calculate",
        headers={"Authorization": f"Bearer {clinician_token}"},
        json={
            "decision_event_id": "dec_demo_001",
            "encounter_ref": "enc_b_01",
            "order_ref": "ord_b_001",
            "facility_ref": "facility_b",
            "clinician_ref": "clinician_b_01",
            "test_name": "Full Blood Count",
            "reviewed_record_ref": "rep_fac_a_004",
            "outcome": "REUSED_PRIOR_RESULT",
            "reason": "Verified Facility A CBC accepted by clinician",
            "otherwise_planned": True,
            "repeat_order_performed": False,
            "decision_timestamp": now.isoformat(),
        },
    )
    print(json.dumps(dec1.json(), indent=2))

    print("4) Recording clinically necessary repeat (Malaria Parasite Microscopy) -> 0 savings...")
    dec2 = client.post(
        "/api/v1/impact/calculate",
        headers={"Authorization": f"Bearer {clinician_token}"},
        json={
            "decision_event_id": "dec_demo_002",
            "encounter_ref": "enc_b_01",
            "order_ref": "ord_b_002",
            "facility_ref": "facility_b",
            "clinician_ref": "clinician_b_01",
            "test_name": "Malaria Parasite Microscopy",
            "outcome": "REPEAT_CLINICALLY_NECESSARY",
            "reason": "Acute febrile presentation requires current microscopy",
            "otherwise_planned": True,
            "repeat_order_performed": True,
            "decision_timestamp": now.isoformat(),
        },
    )
    print(json.dumps(dec2.json(), indent=2))

    print("5) Aggregated Facility B SDG 12 Impact Summary:")
    agg = client.get(
        "/api/v1/impact/aggregate?facility_ref=facility_b",
        headers={"Authorization": f"Bearer {clinician_token}"},
    )
    print(json.dumps(agg.json(), indent=2))


if __name__ == "__main__":
    run_demo()
