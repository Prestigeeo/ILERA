from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Outcome = Literal["REUSED_PRIOR_RESULT", "REPEAT_CLINICALLY_NECESSARY", "DEFERRED", "REJECTED_PRIOR_RESULT"]


class DecisionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    order_id: str = Field(min_length=1, max_length=64)
    result_id: str | None = Field(default=None, min_length=1, max_length=64)
    outcome: Outcome
    reason: str = Field(min_length=3, max_length=2000)
    otherwise_planned: bool | None = Field(default=None, strict=True)
    repeat_order_performed: bool | None = Field(default=None, strict=True)
    standalone_collection_avoided: bool = Field(default=False, strict=True)

    @model_validator(mode="after")
    def confirmations(self):
        if self.outcome == "REUSED_PRIOR_RESULT":
            if (
                not self.result_id
                or self.otherwise_planned is not True
                or self.repeat_order_performed is not False
            ):
                raise ValueError(
                    "Reuse requires a reviewed result, planned repeat and explicit non-performance."
                )
        elif self.standalone_collection_avoided:
            raise ValueError("Standalone collection savings require confirmed reuse.")
        if self.outcome == "REJECTED_PRIOR_RESULT" and not self.result_id:
            raise ValueError("Rejecting a result requires its reference.")
        return self


class CorrectionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=2000)
    decision: DecisionInput


class ReversalInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=2000)


class DecisionResponse(DecisionInput):
    decision_id: str
    decided_at: str
    actor_id: str
    facility_id: str
    active: bool
    previous_decision_id: str | None = None
    impact: dict


class ReversalResponse(BaseModel):
    change_id: str
    decision_id: str
    reversed: Literal[True] = True


class ImpactMetric(BaseModel):
    key: str
    label: str
    value: float | None
    unit: str
    classification: Literal["Simulated", "Unavailable"]
    source: str
    methodology_note: str


class FacilityOverview(BaseModel):
    enrolled_patients: int = 0
    total_visits: int = 0
    verified_lab_results: int = 0
    emergency_access_count: int = 0


class ImpactResponse(BaseModel):
    metrics: list[ImpactMetric]
    confirmed_avoided_tests: int
    clinically_necessary_repeats: int
    override_count: int
    decision_breakdown: dict[str, int]
    facility_overview: FacilityOverview | None = None
    updated_at: str
