"""Facility-scoped audit metadata, with bounded keyset pagination."""

from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, Query

from ilera_core.identity import audit, deny, iso
from ilera_core.schemas import Staff

# Preserve the existing mock UI's filter contract while retaining real event names.
ACTION_ALIASES = {
    "CARD_SCANNED": "PATIENT_IDENTITY_RESOLVED",
    "ACCESS_REQUESTED": "ACCESS_REQUEST_CREATED_SIMULATED",
    "ACCESS_APPROVED": "ACCESS_APPROVED_SIMULATED",
    "ACCESS_DENIED": "ACCESS_DENIED_SIMULATED",
    "ACCESS_REVOKED": "ACCESS_REVOKED_SIMULATED",
    "RESULT_SUBMITTED": "DIAGNOSTIC_RESULT_RECORDED",
    "CLINICAL_HISTORY_VIEWED": "CLINICAL_HISTORY_READ",
    "DIAGNOSTIC_MATCH_CHECKED": "HISTORICAL_MATCH_REQUESTED",
    "EMERGENCY_ACCESS": "EMERGENCY_ACCESS_GRANTED",
}


def masked_patient(connection, target):
    # Resolve entity references internally; never return raw IDs, values or reasons.
    row = connection.execute(
        "SELECT patient_id FROM patients WHERE patient_id=? "
        "UNION ALL SELECT patient_id FROM access_grants WHERE grant_id=? "
        "UNION ALL SELECT patient_id FROM encounters WHERE encounter_id=? "
        "UNION ALL SELECT patient_id FROM diagnostic_results WHERE result_id=? "
        "UNION ALL SELECT patient_id FROM test_orders WHERE order_id=? "
        "UNION ALL SELECT o.patient_id FROM decisions d JOIN test_orders o "
        "ON o.order_id=d.order_id WHERE d.decision_id=? LIMIT 1",
        (target,) * 6,
    ).fetchone()
    return f"ILR-****{row[0][-4:]}" if row else "Not applicable"


def audit_router(database, current_staff, clock):
    router = APIRouter()

    @router.get("/audit")
    def trail(
        staff: Staff = Depends(current_staff),
        action: str = Query(default="", max_length=100),
        actor: str = Query(default="", max_length=254),
        from_date: date | None = Query(default=None, alias="from"),
        to_date: date | None = Query(default=None, alias="to"),
        limit: int = Query(default=100, ge=1, le=200),
        cursor: str | None = Query(default=None, pattern=r"^[0-9]{1,12}:[a-f0-9]{32}$"),
    ):
        if staff.role not in {"FACILITY_ADMIN"}:
            deny(403, "ROLE_FORBIDDEN", "This role cannot read facility audit events.")
        if from_date and to_date and from_date > to_date:
            deny(422, "INVALID_DATE_RANGE", "From date must not follow to date.")
        clauses = ["e.facility_id=?"]
        values = [staff.facility_id]
        if action == "DECISION_":
            clauses.append("instr(e.action, 'CLINICIAN_DECISION_')=1")
        elif action:
            clauses.append("e.action=?")
            values.append(ACTION_ALIASES.get(action, action))
        if actor:
            clauses.append("instr(lower(s.name), lower(?))>0")
            values.append(actor)
        for bound, operator, extra in ((from_date, ">=", 0), (to_date, "<", 86400)):
            if bound:
                clauses.append(f"e.occurred_at{operator}?")
                values.append(int(datetime.combine(bound, datetime.min.time(), UTC).timestamp()) + extra)
        if cursor:
            timestamp, event_id = cursor.split(":")
            clauses.append("(e.occurred_at, e.event_id)<(?, ?)")
            values.extend([int(timestamp), event_id])
        with database.connect() as connection:
            rows = connection.execute(
                "SELECT e.*, s.name AS actor_name, s.role AS actor_role, f.name AS facility_name "
                "FROM audit_events e JOIN staff s ON s.staff_id=e.actor_id "
                "JOIN facilities f ON f.facility_id=e.facility_id WHERE "
                + " AND ".join(clauses)
                + " ORDER BY e.occurred_at DESC, e.event_id DESC LIMIT ?",
                (*values, limit + 1),
            ).fetchall()
            events = [
                {
                    "event_id": row["event_id"],
                    "timestamp": iso(row["occurred_at"]),
                    "actor_id": row["actor_id"],
                    "actor_name": row["actor_name"],
                    "actor_role": row["actor_role"],
                    "facility_name": row["facility_name"],
                    "action": row["action"],
                    "target_patient_masked": masked_patient(connection, row["target_ref"]),
                }
                for row in rows[:limit]
            ]
            next_cursor = (
                f"{rows[limit - 1]['occurred_at']}:{rows[limit - 1]['event_id']}"
                if len(rows) > limit
                else None
            )
            audit(connection, staff, "FACILITY_AUDIT_READ", staff.facility_id, int(clock()))
        return {"events": events, "next_cursor": next_cursor}

    return router
