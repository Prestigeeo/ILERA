"""Shared Pydantic schemas across ILERA Intelligence Service modules."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

VerificationStatus = Literal["verified", "unverified", "preliminary", "amended"]
RecordStatus = Literal["final", "preliminary", "amended", "cancelled", "entered-in-error", "superseded"]
MatchClassification = Literal[
    "POTENTIAL_HISTORICAL_MATCH",
    "REVIEW_REQUIRED",
    "INSUFFICIENT_CONTEXT",
    "NO_MATCH_IN_AUTHORIZED_RECORDS",
    "UNVERIFIED_RECORD_AVAILABLE",
    "SERVICE_UNAVAILABLE",
]
DecisionOutcome = Literal[
    "REUSED_PRIOR_RESULT",
    "REPEAT_CLINICALLY_NECESSARY",
    "DEFERRED",
    "REJECTED_PRIOR_RESULT",
]
ImpactClassification = Literal["Observed", "Estimated", "Simulated", "Unavailable"]


class ErrorDetail(BaseModel):
    """Standard safe API error detail."""

    code: str
    message: str
    correlation_id: str
    retryable: bool = False


class ErrorResponse(BaseModel):
    """Envelope for structured API errors."""

    error: ErrorDetail


class HealthStatusResponse(BaseModel):
    """Health and readiness check response."""

    status: Literal["ok", "ready", "degraded"]
    service: str
    version: str
    synthetic_only: bool
    terminology_version: str
    policy_version: str
    coefficient_version: str


class DiagnosticRecordInput(BaseModel):
    """Authorized historical diagnostic record supplied by core backend (FHIR-inspired)."""

    record_id: str = Field(min_length=1, max_length=128)
    patient_ref: str = Field(min_length=1, max_length=128)
    encounter_ref: str | None = Field(default=None, max_length=128)
    source_facility_id: str = Field(min_length=1, max_length=128)
    source_facility_name: str = Field(min_length=1, max_length=256)
    test_name: str = Field(min_length=1, max_length=256)
    terminology_code: str | None = Field(default=None, max_length=64)
    terminology_system: str | None = Field(default=None, max_length=64)
    diagnostic_category: str = Field(default="laboratory", max_length=64)
    specimen: str | None = Field(default=None, max_length=128)
    methodology: str | None = Field(default=None, max_length=128)
    result_value: str | None = Field(default=None, max_length=512)
    result_unit: str | None = Field(default=None, max_length=64)
    reference_range: str | None = Field(default=None, max_length=128)
    collected_at: datetime | None = None
    issued_at: datetime
    record_status: RecordStatus = "final"
    verification_status: VerificationStatus = "verified"
    clinical_indication: str | None = Field(default=None, max_length=512)
    provenance_ref: str | None = Field(default=None, max_length=128)
    superseded_by: str | None = Field(default=None, max_length=128)


class ProposedTestInput(BaseModel):
    """Diagnostic test order currently being considered by a clinician."""

    name: str = Field(min_length=1, max_length=256)
    terminology_code: str | None = Field(default=None, max_length=64)
    specimen: str | None = Field(default=None, max_length=128)
    methodology: str | None = Field(default=None, max_length=128)
    clinical_indication: str | None = Field(default=None, max_length=512)


class TerminologyNormalizeRequest(BaseModel):
    """Request to normalize a clinical test name and optional measurement value/unit."""

    request_id: str = Field(min_length=1, max_length=128)
    test_name: str = Field(min_length=1, max_length=256)
    terminology_code: str | None = Field(default=None, max_length=64)
    specimen: str | None = Field(default=None, max_length=128)
    result_value: float | str | None = None
    result_unit: str | None = Field(default=None, max_length=64)
    target_unit: str | None = Field(default=None, max_length=64)


class TerminologyCandidate(BaseModel):
    """Alternative candidate concept returned when input is ambiguous."""

    concept_id: str
    canonical_name: str
    terminology_system: str
    terminology_code: str
    specimen_group: str
    matching_score: float


class TerminologyNormalizeResponse(BaseModel):
    """Standardized terminology and unit normalization response."""

    request_id: str
    original_test_name: str
    normalized_test_name: str | None
    canonical_concept_id: str | None
    diagnostic_category: str | None
    specimen_group: str | None
    original_result: float | str | None = None
    original_unit: str | None = None
    normalized_result: float | str | None = None
    normalized_unit: str | None = None
    terminology_system: str | None = None
    terminology_code: str | None = None
    terminology_version: str
    mapping_method: str
    mapping_quality_score: float = Field(ge=0.0, le=1.0)
    ambiguous: bool = False
    abstained: bool = False
    review_required: bool = True
    unit_conversion_note: str | None = None
    alternative_candidates: list[TerminologyCandidate] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)


class DiagnosticMatchRequest(BaseModel):
    """Request to match a proposed diagnostic test against authorized patient records."""

    request_id: str = Field(min_length=1, max_length=128)
    patient_ref: str = Field(min_length=1, max_length=128)
    encounter_ref: str = Field(min_length=1, max_length=128)
    facility_ref: str | None = Field(default=None, max_length=128)
    requested_test: ProposedTestInput
    request_timestamp: datetime | None = None
    authorized_records: list[DiagnosticRecordInput] = Field(default_factory=list, max_length=500)


class CandidateMatch(BaseModel):
    """Explainable historical diagnostic candidate."""

    record_id: str
    normalized_test_name: str
    original_test_name: str
    terminology_code: str | None = None
    terminology_system: str | None = None
    source_facility_id: str
    source_facility_name: str
    issued_at: datetime
    age_days: float
    result_value: str | None = None
    result_unit: str | None = None
    reference_range: str | None = None
    specimen: str | None = None
    methodology: str | None = None
    record_status: RecordStatus
    verification_status: VerificationStatus
    matching_method: str
    matching_score: float = Field(ge=0.0, le=1.0)
    reasons: list[str]
    limitations: list[str]
    evidence_refs: list[str]


class ExcludedCandidateNote(BaseModel):
    """Record excluded due to clinical incompatibility, status, or missing scope."""

    record_id: str
    test_name: str
    exclusion_reason: str


class DiagnosticMatchResponse(BaseModel):
    """Response containing candidate historical diagnostic records and safety metadata."""

    request_id: str
    patient_ref: str
    encounter_ref: str
    status: MatchClassification
    normalized_requested_test: str | None = None
    requested_terminology_code: str | None = None
    candidates: list[CandidateMatch] = Field(default_factory=list)
    excluded_records: list[ExcludedCandidateNote] = Field(default_factory=list)
    clinical_review_required: Literal[True] = True
    model_version: str
    policy_version: str
    explanation: str
    limitations: list[str] = Field(default_factory=list)
