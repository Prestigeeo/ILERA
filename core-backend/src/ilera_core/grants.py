"""Synthetic-demo consent lifecycle, with per-request simulated OTP and persistent grants."""

import hmac
import json
import secrets
from collections.abc import Callable

from fastapi import APIRouter, Depends

from ilera_core.authorization import ROLE_PURPOSE, ROLE_SCOPES, active_grant, effective_status
from ilera_core.db import Database
from ilera_core.grant_schemas import (
    AccessRequestInput,
    ApprovalInput,
    EmergencyAccessInput,
    GrantResponse,
)
from ilera_core.identity import audit, deny, iso, patient_row
from ilera_core.schemas import Staff

PENDING_SECONDS = 300
MAX_OTP_ATTEMPTS = 5


def owned_request(connection, grant_id: str, staff: Staff):
    row = connection.execute(
        "SELECT * FROM access_grants WHERE grant_id=? AND actor_id=? AND facility_id=? AND actor_role=?",
        (grant_id, staff.staff_id, staff.facility_id, staff.role),
    ).fetchone()
    if row is None:
        deny(404, "ACCESS_REQUEST_NOT_FOUND", "Access request not found.")
    return row


def response_for(row, staff: Staff, now: int, *, expose_otp: bool = False):
    status = effective_status(row, now)
    keys = row.keys()
    is_emergency = bool(row["is_emergency"]) if "is_emergency" in keys else False
    emergency_reason = row["emergency_reason"] if "emergency_reason" in keys else None
    return GrantResponse(
        grant_id=row["grant_id"],
        request_id=row["grant_id"],
        patient_id=row["patient_id"],
        facility_id=row["facility_id"],
        facility_name=staff.facility_name,
        actor_id=row["actor_id"],
        actor_name=staff.name,
        actor_role=row["actor_role"],
        scope=json.loads(row["scope"]),
        purpose=row["purpose"],
        status=status,
        expires_at=iso(row["expires_at"]) if row["expires_at"] is not None else None,
        server_time=iso(now),
        created_at=iso(row["created_at"]),
        **({"simulated_otp": row["simulated_otp"]} if expose_otp and status == "PENDING" else {}),
        approval_mode="EMERGENCY_OVERRIDE" if is_emergency else "SIMULATED_OTP",
        is_emergency=is_emergency,
        emergency_reason=emergency_reason,
    )


def grants_router(
    database: Database,
    current_staff: Callable,
    clock: Callable,
    *,
    expose_otp: bool = False,
) -> APIRouter:
    router = APIRouter(tags=["Synthetic patient authorization"])

    @router.post(
        "/access-requests", response_model=GrantResponse, response_model_exclude_unset=True, status_code=201
    )
    def create_request(payload: AccessRequestInput, staff: Staff = Depends(current_staff)):
        if staff.role not in ROLE_SCOPES or not set(payload.scope).issubset(ROLE_SCOPES[staff.role]):
            deny(403, "ROLE_FORBIDDEN", "This role cannot request the selected scopes.")
        if payload.purpose != ROLE_PURPOSE[staff.role]:
            deny(403, "PURPOSE_FORBIDDEN", "Purpose does not match this staff role.")
        now = int(clock())
        grant_id = "grant_" + secrets.token_urlsafe(24)
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            patient_row(connection, payload.patient_id)
            # A fresh request replaces all prior scopes for this actor/patient, so later denial
            # or revocation cannot accidentally leave an older approval usable.
            previous = connection.execute(
                "SELECT grant_id FROM access_grants WHERE patient_id=? AND actor_id=? "
                "AND status IN ('PENDING','APPROVED')",
                (payload.patient_id, staff.staff_id),
            ).fetchall()
            for row in previous:
                connection.execute(
                    "UPDATE access_grants SET status='REVOKED',ended_at=?,simulated_otp=NULL WHERE grant_id=?",
                    (now, row["grant_id"]),
                )
                audit(connection, staff, "ACCESS_REQUEST_SUPERSEDED", row["grant_id"], now)
            connection.execute(
                "INSERT INTO access_grants (grant_id,patient_id,facility_id,actor_id,actor_role,scope,purpose,"
                "status,created_at,pending_expires_at,simulated_otp) VALUES (?,?,?,?,?,?,?,'PENDING',?,?,?)",
                (
                    grant_id,
                    payload.patient_id,
                    staff.facility_id,
                    staff.staff_id,
                    staff.role,
                    json.dumps(payload.scope),
                    payload.purpose,
                    now,
                    now + PENDING_SECONDS,
                    f"{secrets.randbelow(1_000_000):06d}",
                ),
            )
            audit(connection, staff, "ACCESS_REQUEST_CREATED_SIMULATED", grant_id, now)
            return response_for(owned_request(connection, grant_id, staff), staff, now, expose_otp=expose_otp)

    @router.post(
        "/access-requests/emergency",
        response_model=GrantResponse,
        response_model_exclude_unset=True,
        status_code=201,
    )
    def create_emergency_access(
        payload: EmergencyAccessInput,
        staff: Staff = Depends(current_staff),
    ):
        if staff.role != "CLINICIAN":
            deny(403, "ROLE_FORBIDDEN", "Only clinicians may activate emergency access.")
        now = int(clock())
        grant_id = "grant_" + secrets.token_urlsafe(24)
        full_reason = f"{payload.category}: {payload.reason}"
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            patient_row(connection, payload.patient_id)
            previous = connection.execute(
                "SELECT grant_id FROM access_grants WHERE patient_id=? AND actor_id=? "
                "AND status IN ('PENDING','APPROVED')",
                (payload.patient_id, staff.staff_id),
            ).fetchall()
            for row in previous:
                connection.execute(
                    "UPDATE access_grants SET status='REVOKED',ended_at=?,simulated_otp=NULL WHERE grant_id=?",
                    (now, row["grant_id"]),
                )
                audit(connection, staff, "ACCESS_REQUEST_SUPERSEDED", row["grant_id"], now)
            connection.execute(
                "INSERT INTO access_grants "
                "(grant_id,patient_id,facility_id,actor_id,actor_role,scope,purpose,"
                "status,created_at,pending_expires_at,expires_at,approved_at,is_emergency,emergency_reason) "
                "VALUES (?,?,?,?,?,?,?,'APPROVED',?,?,?,?,1,?)",
                (
                    grant_id,
                    payload.patient_id,
                    staff.facility_id,
                    staff.staff_id,
                    staff.role,
                    json.dumps(["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"]),
                    "Diagnostic review",
                    now,
                    now,
                    now + payload.duration_minutes * 60,
                    now,
                    full_reason,
                ),
            )
            audit(connection, staff, "EMERGENCY_ACCESS_GRANTED", grant_id, now)
            return response_for(owned_request(connection, grant_id, staff), staff, now)

    @router.get(
        "/access-requests/{grant_id}", response_model=GrantResponse, response_model_exclude_unset=True
    )
    def get_request(grant_id: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            return response_for(
                owned_request(connection, grant_id, staff), staff, int(clock()), expose_otp=expose_otp
            )

    @router.get(
        "/patients/{patient_id}/active-grant",
        response_model=GrantResponse | None,
        response_model_exclude_unset=True,
    )
    def get_active(patient_id: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            row = active_grant(connection, staff, patient_id, int(clock()))
            return response_for(row, staff, int(clock())) if row is not None else None

    @router.post(
        "/access-requests/{grant_id}/approve", response_model=GrantResponse, response_model_exclude_unset=True
    )
    def approve(grant_id: str, payload: ApprovalInput, staff: Staff = Depends(current_staff)):
        now = int(clock())
        wrong_code = False
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = owned_request(connection, grant_id, staff)
            status = effective_status(row, now)
            if status != "PENDING":
                deny(409, "REQUEST_NOT_PENDING", "Only an unexpired pending request can be approved.")
            if not hmac.compare_digest(payload.otp_code, row["simulated_otp"] or ""):
                attempts = row["failed_attempts"] + 1
                connection.execute(
                    "UPDATE access_grants SET failed_attempts=? WHERE grant_id=?", (attempts, grant_id)
                )
                if attempts >= MAX_OTP_ATTEMPTS:
                    connection.execute(
                        "UPDATE access_grants SET status='DENIED',ended_at=?,simulated_otp=NULL WHERE grant_id=?",
                        (now, grant_id),
                    )
                    audit(connection, staff, "ACCESS_OTP_LOCKED", grant_id, now)
                else:
                    audit(connection, staff, "ACCESS_OTP_REJECTED", grant_id, now)
                wrong_code = True
            else:
                connection.execute(
                    "UPDATE access_grants SET status='APPROVED',approved_at=?,expires_at=?,simulated_otp=NULL WHERE grant_id=?",
                    (now, now + payload.duration_minutes * 60, grant_id),
                )
                audit(connection, staff, "ACCESS_APPROVED_SIMULATED", grant_id, now)
            result = response_for(owned_request(connection, grant_id, staff), staff, now)
        # Raise after commit so failure counts and lockout survive requests and restarts.
        if wrong_code:
            deny(403, "OTP_INVALID", "The simulated approval code is incorrect.")
        return result

    def end_request(grant_id: str, staff: Staff, target: str):
        now = int(clock())
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = owned_request(connection, grant_id, staff)
            status = effective_status(row, now)
            if status == target:
                return response_for(row, staff, now)
            allowed = {"PENDING"} if target == "DENIED" else {"PENDING", "APPROVED"}
            if status not in allowed:
                deny(409, "REQUEST_STATE_CONFLICT", "This request cannot transition to the requested state.")
            connection.execute(
                "UPDATE access_grants SET status=?,ended_at=?,simulated_otp=NULL WHERE grant_id=?",
                (target, now, grant_id),
            )
            audit(connection, staff, "ACCESS_" + target + "_SIMULATED", grant_id, now)
            return response_for(owned_request(connection, grant_id, staff), staff, now)

    @router.post(
        "/access-requests/{grant_id}/deny", response_model=GrantResponse, response_model_exclude_unset=True
    )
    def deny_request(grant_id: str, staff: Staff = Depends(current_staff)):
        return end_request(grant_id, staff, "DENIED")

    @router.post("/grants/{grant_id}/revoke", response_model=GrantResponse, response_model_exclude_unset=True)
    def revoke(grant_id: str, staff: Staff = Depends(current_staff)):
        return end_request(grant_id, staff, "REVOKED")

    return router
