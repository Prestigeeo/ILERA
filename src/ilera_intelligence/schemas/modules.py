"""Pydantic schemas for Sustainability Impact (Module E), Document Extraction (Module A), and Patient Summary (Module D)."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from ilera_intelligence.schemas.clinical import (
    DecisionOutcome,
    ImpactClassification,
    VerificationStatus,
)

# ---------------------------------------------------------------------------
# Module E: Sustainability & Impact Schemas
# ---------------------------------------------------------------------------


class ImpactDecisionEvent(BaseModel):
    """Validated clinician review decision event from AY's core backend."""

    decision_event_id: str = Field(min_length=1, max_length=128)
    encounter_ref: str = Field(min_length=1, max_length=128)
    order_ref: str = Field(min_length=1, max_length=128)
    facility_ref: str = Field(min_length=1, max_length=128)
    clinician_ref: str = Field(min_length=1, max_length=128)
    test_name: str = Field(min_length=1, max_length=256)
    test_category: str = Field(default="laboratory", max_length=64)
    canonical_concept_id: str | None = Field(default=None, max_length=64)
    reviewed_record_ref: str | None = Field(default=None, max_length=128)
    outcome: DecisionOutcome
    reason: str = Field(min_length=1, max_length=512)
    otherwise_planned: bool = False
    repeat_order_performed: bool = True
    decision_timestamp: datetime
    unit_price_ngn: float | None = Field(default=None, ge=0.0)
    price_is_proxy: bool = True
    is_reversal: bool = False
    reverses_event_id: str | None = Field(default=None, max_length=128)
    coefficient_version: str | None = None


class ClassifiedMetricValue(BaseModel):
    """Numeric or unavailable metric tagged with explicit evidence classification."""

    value: float | int | None
    unit: str
    classification: ImpactClassification
    source_or_note: str


class ImpactSingleResponse(BaseModel):
    """Response for recording/calculating an individual clinician decision event."""

    decision_event_id: str
    idempotent_replay: bool = False
    counted_as_avoided_repeat: bool
    counted_as_clinically_necessary_repeat: bool
    reversed: bool = False
    canonical_concept_id: str | None
    estimated_patient_savings_ngn: ClassifiedMetricValue
    estimated_co2e_avoided_grams: ClassifiedMetricValue
    estimated_consumables_avoided: ClassifiedMetricValue
    estimated_waste_mass_avoided_grams: ClassifiedMetricValue
    estimated_electricity_avoided_kwh: ClassifiedMetricValue
    coefficient_version: str
    notes: list[str] = Field(default_factory=list)


class ImpactAggregateRequest(BaseModel):
    """Filter criteria for aggregating recorded impact metrics."""

    facility_ref: str | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None


class ImpactAggregateResponse(BaseModel):
    """Aggregated sustainability and operational efficiency report."""

    facility_ref: str | None = None
    total_decision_events: int
    avoided_repeat_tests: ClassifiedMetricValue
    clinically_necessary_repeats: ClassifiedMetricValue
    deferred_or_rejected_reviews: ClassifiedMetricValue
    estimated_gross_patient_savings_ngn: ClassifiedMetricValue
    estimated_co2e_avoided_grams: ClassifiedMetricValue
    estimated_consumables_avoided: ClassifiedMetricValue
    estimated_waste_mass_avoided_grams: ClassifiedMetricValue
    estimated_electricity_avoided_kwh: ClassifiedMetricValue
    estimated_admin_minutes_saved: ClassifiedMetricValue
    coefficient_version: str
    lifecycle_caveats: list[str]
    source_event_ids: list[str]


# ---------------------------------------------------------------------------
# Module A: Document Intelligence Schemas (P1)
# ---------------------------------------------------------------------------


class EvidenceReference(BaseModel):
    """Traceable provenance pointer for every extracted clinical field."""

    source_document_id: str
    document_fingerprint_sha256: str
    page: int = Field(ge=1)
    text_span: str
    bbox: list[float] | None = None
    extraction_method: str
    parser_version: str
    extracted_at: datetime


class ExtractedObservationField(BaseModel):
    """Structured diagnostic row extracted from an untrusted medical document."""

    test_name: str
    normalized_test_name: str | None = None
    terminology_code: str | None = None
    result_value: str | None = None
    result_unit: str | None = None
    reference_range: str | None = None
    specimen: str | None = None
    sample_collection_date: str | None = None
    report_issue_date: str | None = None
    extraction_quality: float = Field(ge=0.0, le=1.0)
    uncertain: bool = False
    verification_status: Literal["unverified"] = "unverified"
    evidence: EvidenceReference


class DocumentExtractionResponse(BaseModel):
    """Response from Module A secure medical document extraction."""

    document_id: str
    patient_ref: str
    document_fingerprint_sha256: str
    duplicate_ingestion_detected: bool = False
    document_category: str
    mime_type: str
    page_count: int
    prompt_injection_detected: bool = False
    security_warnings: list[str] = Field(default_factory=list)
    extracted_facility_name: str | None = None
    extracted_patient_name_untrusted: str | None = None
    patient_identity_note: str = (
        "Extracted patient name is untrusted metadata and never establishes patient identity."
    )
    observations: list[ExtractedObservationField] = Field(default_factory=list)
    flagged_incomplete_fields: list[str] = Field(default_factory=list)
    verification_status: VerificationStatus = "unverified"
    requires_human_verification: Literal[True] = True
    limitations: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Module D: Evidence-Grounded Patient Summary Schemas (P1)
# ---------------------------------------------------------------------------


class ClinicalSummaryItem(BaseModel):
    """Single factual item in a patient summary backed by record provenance."""

    category: Literal[
        "chronic_condition",
        "allergy",
        "current_medication",
        "previous_medication",
        "diagnostic_result",
        "imaging_finding",
        "encounter",
        "procedure",
        "immunization",
        "clinical_observation",
    ]
    statement: str
    recorded_date: str | None = None
    verification_status: VerificationStatus = "verified"
    evidence_refs: list[str] = Field(min_length=1)


class PatientSummaryInputRecord(BaseModel):
    """Authorized non-lab or lab summary record supplied by core backend."""

    record_id: str = Field(min_length=1)
    patient_ref: str = Field(min_length=1)
    category: Literal[
        "chronic_condition",
        "allergy",
        "current_medication",
        "previous_medication",
        "diagnostic_result",
        "imaging_finding",
        "encounter",
        "procedure",
        "immunization",
        "clinical_observation",
    ]
    summary_text: str = Field(min_length=1, max_length=1000)
    recorded_date: str | None = None
    facility_name: str | None = None
    verification_status: VerificationStatus = "verified"
    conflict_group: str | None = None


class PatientSummaryRequest(BaseModel):
    """Request to build an evidence-grounded IPS-inspired summary."""

    request_id: str = Field(min_length=1, max_length=128)
    patient_ref: str = Field(min_length=1, max_length=128)
    include_narrative: bool = False
    records: list[PatientSummaryInputRecord] = Field(default_factory=list, max_length=500)


class PatientSummaryResponse(BaseModel):
    """Evidence-grounded patient summary with explicit gaps and conflicts."""

    request_id: str
    patient_ref: str
    generation_mode: Literal["deterministic_template", "grounded_narrative_validated"]
    evidence_bundle_version: str
    items: list[ClinicalSummaryItem] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)
    conflicting_information: list[str] = Field(default_factory=list)
    unverified_records_note: str | None = None
    narrative_summary: str | None = None
    narrative_citations: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
