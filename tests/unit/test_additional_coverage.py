"""Additional tests for JSON/CSV/image extraction, metrics endpoint, and mock backend adapter."""

from __future__ import annotations

import io
import json

import pytest
from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin

from ilera_intelligence.api.dependencies.services import get_container
from ilera_intelligence.core.config import get_settings
from ilera_intelligence.core.security import mint_service_token
from ilera_intelligence.integrations.backend_client import MockCoreBackendClient
from ilera_intelligence.main import create_app


def _token(role: str, scopes: list[str], patient_ref: str = "pat_extra_1") -> str:
    return mint_service_token(
        settings=get_settings(),
        actor_id="actor_extra",
        role=role,  # type: ignore[arg-type]
        facility_id="facility_a",
        patient_ref=patient_ref,
        grant_id="grant_extra",
        scope=scopes,
    )


def test_json_csv_and_duplicate_document_extraction() -> None:
    get_container.cache_clear()
    container = get_container()
    container.document_extractor.reset_duplicate_cache()
    client = TestClient(create_app(get_settings()))
    headers = {"Authorization": f"Bearer {_token('lab_staff', ['documents:extract'])}"}

    json_payload = json.dumps(
        {
            "facility_name": "Yaba Reference Clinic (Synthetic)",
            "report_issue_date": "2026-11-21",
            "observations": [
                {
                    "test_name": "FBS",
                    "result_value": "94",
                    "result_unit": "mg/dL",
                    "specimen": "serum",
                }
            ],
        }
    ).encode("utf-8")

    r1 = client.post(
        "/api/v1/documents/extract",
        headers=headers,
        data={"patient_ref": "pat_extra_1", "document_id": "doc_json_1"},
        files={"file": ("report.json", json_payload, "application/json")},
    )
    assert r1.status_code == 200
    assert r1.json()["duplicate_ingestion_detected"] is False
    assert r1.json()["observations"][0]["normalized_test_name"] == "Fasting Blood Glucose"

    # Re-uploading identical bytes for same patient flags duplicate ingestion
    r2 = client.post(
        "/api/v1/documents/extract",
        headers=headers,
        data={"patient_ref": "pat_extra_1", "document_id": "doc_json_2"},
        files={"file": ("report.json", json_payload, "application/json")},
    )
    assert r2.status_code == 200
    assert r2.json()["duplicate_ingestion_detected"] is True

    csv_bytes = b"test_name,result_value,result_unit,specimen\nMP Test,Positive,,whole blood\n"
    r_csv = client.post(
        "/api/v1/documents/extract",
        headers=headers,
        data={"patient_ref": "pat_extra_1"},
        files={"file": ("report.csv", csv_bytes, "text/csv")},
    )
    assert r_csv.status_code == 200
    assert r_csv.json()["observations"][0]["normalized_test_name"] == "Malaria Parasite Microscopy"


def test_png_image_extraction_low_res_and_embedded_text() -> None:
    get_container.cache_clear()
    client = TestClient(create_app(get_settings()))
    headers = {"Authorization": f"Bearer {_token('clinician', ['documents:extract'])}"}

    img = Image.new("RGB", (320, 200), color="white")
    meta = PngImagePlugin.PngInfo()
    meta.add_text("ilera_synthetic_ocr_text", "HbA1c: 6.4 % | Specimen: whole blood")
    buf = io.BytesIO()
    img.save(buf, format="PNG", pnginfo=meta)

    res = client.post(
        "/api/v1/documents/extract",
        headers=headers,
        data={"patient_ref": "pat_extra_1"},
        files={"file": ("scan.png", buf.getvalue(), "image/png")},
    )
    assert res.status_code == 200
    body = res.json()
    assert any("Low-resolution scan" in w for w in body["security_warnings"])
    assert body["observations"][0]["normalized_test_name"] == "Hemoglobin A1c"


def test_summary_terminology_and_metrics_endpoints() -> None:
    get_container.cache_clear()
    client = TestClient(create_app(get_settings()))

    t_norm = client.post(
        "/api/v1/terminology/normalize",
        headers={"Authorization": f"Bearer {_token('clinician', ['intelligence:match'])}"},
        json={"request_id": "n1", "test_name": "E/U/Cr", "specimen": "serum"},
    )
    assert t_norm.status_code == 200
    assert t_norm.json()["terminology_code"] == "24320-4"

    t_sum = client.post(
        "/api/v1/patients/summary",
        headers={"Authorization": f"Bearer {_token('clinician', ['summary:read'])}"},
        json={
            "request_id": "s1",
            "patient_ref": "pat_extra_1",
            "include_narrative": False,
            "records": [
                {
                    "record_id": "rec_s1",
                    "patient_ref": "pat_extra_1",
                    "category": "diagnostic_result",
                    "summary_text": "Malaria Parasite Microscopy negative at Facility A",
                }
            ],
        },
    )
    assert t_sum.status_code == 200
    assert t_sum.json()["narrative_citations"] == ["rec_s1"]

    m_res = client.get("/metrics")
    assert m_res.status_code == 200
    assert "ilera_http_requests_total" in m_res.text


@pytest.mark.asyncio
async def test_mock_backend_adapter_returns_patient_scoped_records() -> None:
    adapter = MockCoreBackendClient()
    recs = await adapter.fetch_authorized_records(patient_ref="pat_syn_001", bearer_token="tok")
    assert len(recs) == 1
    assert recs[0].patient_ref == "pat_syn_001"
    empty = await adapter.fetch_authorized_records(patient_ref="pat_unknown", bearer_token="tok")
    assert empty == []
