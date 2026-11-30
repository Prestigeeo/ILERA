"""Standalone authenticated Patient Portal — strictly isolated from staff sessions."""

import json
import secrets
from collections.abc import Callable
from datetime import date

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from ilera_core.authorization import effective_status
from ilera_core.clinical import encounter_response, result_response
from ilera_core.clinical_schemas import EncounterResponse, ResultResponse
from ilera_core.config import Settings
from ilera_core.db import Database
from ilera_core.identity import deny, full_patient, iso
from ilera_core.identity_schemas import PatientResponse
from ilera_core.security import token_hash

PATIENT_COOKIE = "ilera_patient_session"


class PatientLoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    health_id: str = Field(min_length=4, max_length=64)
    dob: date
    phone: str = Field(min_length=4, max_length=32)


class PatientApproveInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    duration_minutes: int = Field(default=30, ge=1, le=60, strict=True)


class PatientAuthSession(BaseModel):
    patient: PatientResponse


class PatientGrantView(BaseModel):
    grant_id: str
    patient_id: str
    facility_id: str
    facility_name: str
    actor_id: str
    actor_name: str
    actor_role: str
    scope: list[str]
    purpose: str
    status: str
    created_at: str
    expires_at: str | None = None
    server_time: str
    approval_code: str | None = None
    is_emergency: bool = False
    emergency_reason: str | None = None


class PatientRecordsResponse(BaseModel):
    patient: PatientResponse
    visits: list[EncounterResponse]
    results: list[ResultResponse]
    access_requests: list[PatientGrantView]


def _patient_grant_view(row, now: int) -> PatientGrantView:
    status = effective_status(row, now)
    keys = row.keys()
    return PatientGrantView(
        grant_id=row["grant_id"],
        patient_id=row["patient_id"],
        facility_id=row["facility_id"],
        facility_name=row["facility_name"],
        actor_id=row["actor_id"],
        actor_name=row["actor_name"],
        actor_role=row["actor_role"],
        scope=json.loads(row["scope"]),
        purpose=row["purpose"],
        status=status,
        created_at=iso(row["created_at"]),
        expires_at=iso(row["expires_at"]) if row["expires_at"] is not None else None,
        server_time=iso(now),
        # Only the authenticated patient receives the 6-digit approval code for pending requests.
        approval_code=row["simulated_otp"] if status == "PENDING" else None,
        is_emergency=bool(row["is_emergency"]) if "is_emergency" in keys else False,
        emergency_reason=row["emergency_reason"] if "emergency_reason" in keys else None,
    )


def patient_portal_router(database: Database, config: Settings, clock: Callable) -> APIRouter:
    router = APIRouter(tags=["Patient portal"])

    def current_patient(request: Request) -> str:
        token = request.cookies.get(PATIENT_COOKIE)
        if not token:
            deny(401, "PATIENT_AUTH_REQUIRED", "Sign in to your patient account.")
        now = int(clock())
        with database.connect() as connection:
            row = connection.execute(
                "SELECT p.patient_id FROM patient_sessions ps "
                "JOIN patients p ON p.patient_id=ps.patient_id "
                "WHERE ps.token_hash=? AND ps.revoked_at IS NULL AND ps.expires_at>?",
                (token_hash(token), now),
            ).fetchone()
            if row is None:
                deny(401, "PATIENT_SESSION_EXPIRED", "Your patient session ended. Sign in again.")
            return row["patient_id"]

    @router.post("/patient-auth/login", response_model=PatientAuthSession)
    def patient_login(payload: PatientLoginInput, request: Request, response: Response):
        now = int(clock())
        client_hash = token_hash("patient:" + (request.client.host if request.client else "unknown"))
        limited = False
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute(
                "DELETE FROM login_attempts WHERE attempted_at<=?", (now - config.login_window_seconds,)
            )
            count = connection.execute(
                "SELECT count(*) FROM login_attempts WHERE client_hash=?", (client_hash,)
            ).fetchone()[0]
            if count >= config.login_limit:
                limited = True
            else:
                connection.execute("INSERT INTO login_attempts VALUES (?, ?)", (client_hash, now))
        if limited:
            deny(429, "LOGIN_RATE_LIMITED", "Too many login attempts. Try again later.")

        health_id = payload.health_id.strip().upper()
        phone_digits = "".join(c for c in payload.phone if c.isdecimal())
        if len(phone_digits) < 4:
            deny(401, "INVALID_PATIENT_CREDENTIALS", "Check your Health ID, date of birth, or phone number.")

        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                "SELECT * FROM patients WHERE patient_id=?", (health_id,)
            ).fetchone()
            if row is None or row["dob"] != payload.dob.isoformat():
                deny(401, "INVALID_PATIENT_CREDENTIALS", "Check your Health ID, date of birth, or phone number.")
            stored_phone = row["normalized_phone"] or ""
            phone_matches = stored_phone == phone_digits or (
                len(phone_digits) >= 4 and stored_phone.endswith(phone_digits)
            )
            if not phone_matches:
                deny(401, "INVALID_PATIENT_CREDENTIALS", "Check your Health ID, date of birth, or phone number.")

            token = secrets.token_urlsafe(32)
            old_token = request.cookies.get(PATIENT_COOKIE)
            if old_token:
                connection.execute(
                    "UPDATE patient_sessions SET revoked_at=? WHERE token_hash=?",
                    (now, token_hash(old_token)),
                )
            connection.execute("DELETE FROM patient_sessions WHERE expires_at<=?", (now,))
            connection.execute(
                "INSERT INTO patient_sessions VALUES (?, ?, ?, ?, NULL)",
                (token_hash(token), row["patient_id"], now, now + config.session_seconds),
            )
            patient_obj = full_patient(connection, row)

        response.set_cookie(
            PATIENT_COOKIE,
            token,
            max_age=config.session_seconds,
            httponly=True,
            secure=config.cookie_secure,
            samesite="strict",
            path="/",
        )
        return PatientAuthSession(patient=patient_obj)

    @router.get("/patient-auth/me", response_model=PatientAuthSession)
    def patient_me(patient_id: str = Depends(current_patient)):
        with database.connect() as connection:
            row = connection.execute("SELECT * FROM patients WHERE patient_id=?", (patient_id,)).fetchone()
            if row is None:
                deny(401, "PATIENT_SESSION_EXPIRED", "Patient account not found.")
            return PatientAuthSession(patient=full_patient(connection, row))

    @router.post("/patient-auth/logout")
    def patient_logout(request: Request, response: Response):
        token = request.cookies.get(PATIENT_COOKIE)
        if token:
            with database.connect() as connection:
                connection.execute(
                    "UPDATE patient_sessions SET revoked_at=? WHERE token_hash=?",
                    (int(clock()), token_hash(token)),
                )
        response.delete_cookie(
            PATIENT_COOKIE, path="/", secure=config.cookie_secure, httponly=True, samesite="strict"
        )
        return {"ok": True}

    @router.get(
        "/patient/me/records",
        response_model=PatientRecordsResponse,
        response_model_exclude_none=True,
    )
    def my_records(patient_id: str = Depends(current_patient)):
        now = int(clock())
        with database.connect() as connection:
            row = connection.execute("SELECT * FROM patients WHERE patient_id=?", (patient_id,)).fetchone()
            if row is None:
                deny(401, "PATIENT_SESSION_EXPIRED", "Patient account not found.")
            patient_obj = full_patient(connection, row)

            visit_rows = connection.execute(
                "SELECT e.*, f.name AS facility_name FROM encounters e "
                "JOIN facilities f ON f.facility_id=e.facility_id "
                "WHERE e.patient_id=? ORDER BY e.created_at DESC, e.rowid DESC LIMIT 50",
                (patient_id,),
            ).fetchall()
            result_rows = connection.execute(
                "SELECT * FROM diagnostic_results WHERE patient_id=? "
                "ORDER BY collection_date DESC, recorded_at DESC, result_id LIMIT 100",
                (patient_id,),
            ).fetchall()
            grant_rows = connection.execute(
                "SELECT g.*, f.name AS facility_name, s.name AS actor_name "
                "FROM access_grants g "
                "JOIN facilities f ON f.facility_id=g.facility_id "
                "JOIN staff s ON s.staff_id=g.actor_id "
                "WHERE g.patient_id=? ORDER BY g.created_at DESC, g.rowid DESC LIMIT 25",
                (patient_id,),
            ).fetchall()

            return PatientRecordsResponse(
                patient=patient_obj,
                visits=[encounter_response(r) for r in visit_rows],
                results=[result_response(r) for r in result_rows],
                access_requests=[_patient_grant_view(g, now) for g in grant_rows],
            )

    def _owned_patient_grant(connection, grant_id: str, patient_id: str):
        row = connection.execute(
            "SELECT g.*, f.name AS facility_name, s.name AS actor_name "
            "FROM access_grants g "
            "JOIN facilities f ON f.facility_id=g.facility_id "
            "JOIN staff s ON s.staff_id=g.actor_id "
            "WHERE g.grant_id=? AND g.patient_id=?",
            (grant_id, patient_id),
        ).fetchone()
        if row is None:
            deny(404, "ACCESS_REQUEST_NOT_FOUND", "Access request not found.")
        return row

    @router.post(
        "/patient/me/access-requests/{grant_id}/approve",
        response_model=PatientGrantView,
        response_model_exclude_none=True,
    )
    def approve_as_patient(
        grant_id: str,
        payload: PatientApproveInput | None = None,
        patient_id: str = Depends(current_patient),
    ):
        duration = payload.duration_minutes if payload else 30
        now = int(clock())
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = _owned_patient_grant(connection, grant_id, patient_id)
            status = effective_status(row, now)
            if status != "PENDING":
                deny(409, "REQUEST_NOT_PENDING", "Only an unexpired pending request can be approved.")
            connection.execute(
                "UPDATE access_grants SET status='APPROVED',approved_at=?,expires_at=?,simulated_otp=NULL WHERE grant_id=?",
                (now, now + duration * 60, grant_id),
            )
            connection.execute(
                "INSERT INTO audit_events (event_id,actor_id,facility_id,action,occurred_at,target_ref) VALUES (?,?,?,?,?,?)",
                (secrets.token_hex(16), row["actor_id"], row["facility_id"], "ACCESS_APPROVED", now, grant_id),
            )
            return _patient_grant_view(_owned_patient_grant(connection, grant_id, patient_id), now)

    def _end_as_patient(grant_id: str, patient_id: str, target: str):
        now = int(clock())
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = _owned_patient_grant(connection, grant_id, patient_id)
            status = effective_status(row, now)
            if status == target:
                return _patient_grant_view(row, now)
            allowed = {"PENDING"} if target == "DENIED" else {"PENDING", "APPROVED"}
            if status not in allowed:
                deny(409, "REQUEST_STATE_CONFLICT", "This access request has already ended.")
            connection.execute(
                "UPDATE access_grants SET status=?,ended_at=?,simulated_otp=NULL WHERE grant_id=?",
                (target, now, grant_id),
            )
            connection.execute(
                "INSERT INTO audit_events (event_id,actor_id,facility_id,action,occurred_at,target_ref) VALUES (?,?,?,?,?,?)",
                (secrets.token_hex(16), row["actor_id"], row["facility_id"], "ACCESS_" + target, now, grant_id),
            )
            return _patient_grant_view(_owned_patient_grant(connection, grant_id, patient_id), now)

    @router.post(
        "/patient/me/access-requests/{grant_id}/deny",
        response_model=PatientGrantView,
        response_model_exclude_none=True,
    )
    def deny_as_patient(grant_id: str, patient_id: str = Depends(current_patient)):
        return _end_as_patient(grant_id, patient_id, "DENIED")

    @router.post(
        "/patient/me/grants/{grant_id}/revoke",
        response_model=PatientGrantView,
        response_model_exclude_none=True,
    )
    def revoke_as_patient(grant_id: str, patient_id: str = Depends(current_patient)):
        return _end_as_patient(grant_id, patient_id, "REVOKED")

    return router
