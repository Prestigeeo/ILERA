from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Scope = Literal["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"]


class AccessRequestInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    patient_id: str = Field(min_length=1, max_length=64)
    scope: list[Scope] = Field(min_length=1, max_length=2)
    purpose: Literal["Registration only", "Diagnostic review", "Result entry"]

    @field_validator("scope")
    @classmethod
    def unique_scopes(cls, value):
        if len(value) != len(set(value)):
            raise ValueError("Scopes must be unique.")
        return sorted(value)


class ApprovalInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    otp_code: str = Field(pattern=r"^[0-9]{6}$")
    duration_minutes: int = Field(default=30, ge=1, le=60, strict=True)


class EmergencyAccessInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    patient_id: str = Field(min_length=1, max_length=64)
    category: Literal[
        "Unconscious or unable to consent",
        "Life-threatening emergency",
        "Altered mental state",
    ]
    reason: str = Field(min_length=10, max_length=500)
    attested: Literal[True]
    duration_minutes: int = Field(default=30, ge=5, le=30, strict=True)


class GrantResponse(BaseModel):
    grant_id: str
    request_id: str
    patient_id: str
    facility_id: str
    facility_name: str
    actor_id: str
    actor_name: str
    actor_role: str
    scope: list[Scope]
    purpose: str
    expires_at: str | None
    status: Literal["PENDING", "APPROVED", "DENIED", "EXPIRED", "REVOKED"]
    server_time: str
    created_at: str
    simulated_otp: str | None = None
    approval_mode: Literal["SIMULATED_OTP", "EMERGENCY_OVERRIDE"] = "SIMULATED_OTP"
    is_emergency: bool = False
    emergency_reason: str | None = None
