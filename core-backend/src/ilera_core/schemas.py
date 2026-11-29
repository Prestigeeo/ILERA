from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class LoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=256)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class Staff(BaseModel):
    staff_id: str
    name: str
    email: str
    role: Literal["REGISTRATION_CLERK", "CLINICIAN", "LAB_PERSONNEL", "FACILITY_ADMIN"]
    facility_id: str
    facility_name: str


class AuthSession(BaseModel):
    staff: Staff
