"""Reusable server-side patient scope checks; grants are never bearer credentials."""

import json

from fastapi import HTTPException

from ilera_core.schemas import Staff

ROLE_PURPOSE = {
    "REGISTRATION_CLERK": "Registration only",
    "CLINICIAN": "Diagnostic review",
    "LAB_PERSONNEL": "Result entry",
}
ROLE_SCOPES = {
    "REGISTRATION_CLERK": {"DEMOGRAPHICS"},
    "CLINICIAN": {"DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"},
    "LAB_PERSONNEL": {"DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"},
}


def effective_status(row, now: int) -> str:
    if row["status"] == "PENDING" and row["pending_expires_at"] <= now:
        return "EXPIRED"
    if row["status"] == "APPROVED" and row["expires_at"] <= now:
        return "EXPIRED"
    return row["status"]


def active_grant(connection, staff: Staff, patient_id: str, now: int):
    row = connection.execute(
        "SELECT * FROM access_grants WHERE patient_id=? AND actor_id=? AND facility_id=? "
        "AND actor_role=? AND purpose=? AND status='APPROVED' AND expires_at>? "
        "ORDER BY created_at DESC, rowid DESC LIMIT 1",
        (patient_id, staff.staff_id, staff.facility_id, staff.role, ROLE_PURPOSE.get(staff.role, ""), now),
    ).fetchone()
    return row


def require_patient_access(
    connection,
    staff: Staff,
    patient_id: str,
    scope: str,
    now: int,
    *,
    allowed_roles: set[str],
    purpose: str | None = None,
):
    """Check both role permission and a live patient/facility/actor/role/purpose-bound grant.

    Call inside the transaction that reads/writes the protected records. Clinical history
    endpoints must explicitly use allowed_roles={'CLINICIAN'}; a lab result-entry grant
    never grants clinical history access by itself.
    """
    if staff.role not in allowed_roles or scope not in ROLE_SCOPES.get(staff.role, set()):
        raise HTTPException(
            403, {"code": "ROLE_FORBIDDEN", "message": "Role cannot access this information."}
        )
    row = active_grant(connection, staff, patient_id, now)
    if row is None or scope not in json.loads(row["scope"]) or (purpose and row["purpose"] != purpose):
        raise HTTPException(
            403,
            {
                "code": "PATIENT_ACCESS_REQUIRED",
                "message": "An active patient grant with the required scope is needed.",
            },
        )
    return row
