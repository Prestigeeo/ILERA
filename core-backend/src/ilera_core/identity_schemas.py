"""Public identity contracts matching the existing frontend."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

CardStatus = Literal["ACTIVE", "REVOKED", "REISSUED"]


class EnrollmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=200)
    dob: date
    sex: Literal["Female", "Male", "Other"]
    phone: str = Field(min_length=7, max_length=32)
    address: str = Field(min_length=3, max_length=500)
    next_of_kin: str = Field(default="", max_length=200)
    face_photo_data: str | None = Field(default=None, max_length=700_000)
    biometric_hash: str | None = Field(default=None, max_length=128)
    biometric_finger: str | None = Field(default=None, max_length=32)
    override_duplicate: bool = False
    duplicate_override_reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_review(self):
        if self.override_duplicate and len(self.duplicate_override_reason or "") < 5:
            raise ValueError("Duplicate override requires a review reason.")
        return self


class CardInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    patient_id: str = Field(min_length=1, max_length=64)


class RevokeInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reason: str = Field(min_length=5, max_length=500)


class CardHistory(BaseModel):
    card_ref: str
    status: CardStatus
    issued_at: str
    revoked_at: str | None
    issuer_facility: str


class CardResponse(BaseModel):
    patient_id: str
    card_ref: str
    card_status: CardStatus
    issued_at: str
    issuer_facility: str
    qr_payload: str
    card_history: list[CardHistory]


class PatientResponse(BaseModel):
    patient_id: str
    name: str
    dob: str
    sex: str
    phone: str
    address: str
    next_of_kin: str
    face_photo_data: str | None = None
    biometric_hash: str | None = None
    biometric_finger: str | None = None
    card_ref: str
    card_status: CardStatus
    issued_at: str
    issuer_facility: str
    card_history: list[CardHistory]


class MinimalIdentity(BaseModel):
    patient_id: str
    name: str
    age_band: str
    card_ref: str
    card_status: CardStatus
    issuer_facility: str
    issued_at: str


class EmergencySearchCandidate(BaseModel):
    patient_id: str
    masked_id: str
    name: str
    age_band: str
    issuer_facility: str
    face_photo_data: str | None = None
