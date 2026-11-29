from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class OrderInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    patient_id: str = Field(min_length=1, max_length=64)
    encounter_id: str = Field(min_length=1, max_length=64)
    test_code: str = Field(min_length=1, max_length=64)
    test_name: str = Field(min_length=1, max_length=256)
    specimen: str | None = Field(default=None, max_length=128)
    indication: str | None = Field(default=None, max_length=512)


class OrderResponse(OrderInput):
    order_id: str
    created_at: str


class MatchInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    order_id: str = Field(min_length=1, max_length=64)
    patient_id: str = Field(min_length=1, max_length=64)
    # Kept for existing frontend compatibility; when supplied these must match storage.
    test_code: str | None = Field(default=None, max_length=64)
    test_name: str | None = Field(default=None, max_length=256)
    specimen: str | None = Field(default=None, max_length=128)
    indication: str | None = Field(default=None, max_length=512)


MatchStatus = Literal[
    "POTENTIAL_HISTORICAL_MATCH",
    "REVIEW_REQUIRED",
    "UNVERIFIED_RECORD_AVAILABLE",
    "INSUFFICIENT_CONTEXT",
    "NO_MATCH_IN_AUTHORIZED_RECORDS",
    "SERVICE_UNAVAILABLE",
]


class MatchCandidate(BaseModel):
    result_id: str
    normalized_concept: str
    match_type: Literal["EXACT_CONCEPT", "ALIAS", "SEMANTIC"]
    similarity_score: float = Field(ge=0, le=1)
    reasons: list[str]
    limitations: list[str]
    date: str
    source: str
    verification_status: Literal["VERIFIED", "UNVERIFIED"]
    value: str
    unit: str
    review_required: Literal[True] = True


class MatchResponse(BaseModel):
    status: MatchStatus
    candidates: list[MatchCandidate]
    message: str


class ServiceCandidate(BaseModel):
    record_id: str
    normalized_test_name: str = Field(min_length=1, max_length=256)
    matching_method: str = Field(max_length=128)
    matching_score: float = Field(ge=0, le=1, allow_inf_nan=False)
    reasons: list[str] = Field(max_length=50)
    limitations: list[str] = Field(max_length=50)
    evidence_refs: list[str] = Field(max_length=500)


class ServiceMatchResponse(BaseModel):
    request_id: str
    patient_ref: str
    encounter_ref: str
    status: MatchStatus
    candidates: list[ServiceCandidate] = Field(max_length=500)
    clinical_review_required: Literal[True]
    explanation: str = Field(max_length=10000)
