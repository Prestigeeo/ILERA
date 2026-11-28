"""Core backend integration interface and synthetic mock adapter for AY's backend."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Protocol

import httpx

from ilera_intelligence.core.config import Settings
from ilera_intelligence.core.exceptions import ExternalProviderError
from ilera_intelligence.schemas.clinical import DiagnosticRecordInput


class CoreBackendClient(Protocol):
    """Protocol defining authorized interactions with AY's core backend."""

    async def fetch_authorized_records(
        self, *, patient_ref: str, bearer_token: str
    ) -> list[DiagnosticRecordInput]:
        """Retrieve patient-scoped diagnostic records authorized by the active consent grant."""
        ...


class HttpCoreBackendClient:
    """HTTPX client for AY's FastAPI backend with strict timeouts and safe errors."""

    def __init__(self, settings: Settings) -> None:
        self._base_url = settings.backend_base_url.rstrip("/")
        self._timeout = settings.backend_timeout_seconds

    async def fetch_authorized_records(
        self, *, patient_ref: str, bearer_token: str
    ) -> list[DiagnosticRecordInput]:
        url = f"{self._base_url}/internal/patients/{patient_ref}/diagnostic-records"
        headers = {"Authorization": f"Bearer {bearer_token}"}
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.get(url, headers=headers)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise ExternalProviderError(
                code="BACKEND_UNAVAILABLE",
                message="Core backend failed to supply authorized patient records.",
            ) from exc

        payload = response.json()
        raw_records = payload.get("records", payload) if isinstance(payload, dict) else payload
        return [DiagnosticRecordInput.model_validate(item) for item in raw_records]


class MockCoreBackendClient:
    """In-memory synthetic mock adapter representing AY's backend during standalone tests."""

    def __init__(self, records_by_patient: dict[str, list[DiagnosticRecordInput]] | None = None) -> None:
        if records_by_patient is not None:
            self._records = records_by_patient
        else:
            now = datetime.now(tz=UTC)
            self._records = {
                "pat_syn_001": [
                    DiagnosticRecordInput(
                        record_id="rec_syn_fbc_001",
                        patient_ref="pat_syn_001",
                        encounter_ref="enc_fac_a_001",
                        source_facility_id="facility_a",
                        source_facility_name="Lagos Island General Annex (Synthetic)",
                        test_name="Complete Blood Count",
                        terminology_code="58410-2",
                        terminology_system="LOINC",
                        diagnostic_category="hematology",
                        specimen="whole blood",
                        methodology="automated hematology analyzer",
                        result_value="13.4",
                        result_unit="g/dL",
                        reference_range="12.0 - 16.0 g/dL (Hemoglobin)",
                        collected_at=now - timedelta(days=6),
                        issued_at=now - timedelta(days=6),
                        record_status="final",
                        verification_status="verified",
                        provenance_ref="prov_fac_a_001",
                    )
                ]
            }

    async def fetch_authorized_records(
        self, *, patient_ref: str, bearer_token: str
    ) -> list[DiagnosticRecordInput]:
        _ = bearer_token
        return list(self._records.get(patient_ref, []))
