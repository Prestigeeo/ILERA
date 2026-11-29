"""Transactional clinician decisions, versioned corrections and reversals."""

import json
import secrets
from collections.abc import Callable

from fastapi import APIRouter, Depends, Header, HTTPException

from ilera_core.clinical import payload_hash, remember, replay
from ilera_core.db import Database
from ilera_core.decision_schemas import (
    CorrectionInput,
    DecisionInput,
    DecisionResponse,
    ImpactResponse,
    ReversalInput,
    ReversalResponse,
)
from ilera_core.identity import audit, deny, iso
from ilera_core.impact import ImpactRegistry, aggregate_impact
from ilera_core.orders import authorize_order
from ilera_core.schemas import Staff


def owned_order(connection, order_id, staff, now):
    if staff.role != "CLINICIAN":
        deny(403, "ROLE_FORBIDDEN", "Only clinicians may record or review clinical decisions.")
    order = connection.execute(
        "SELECT * FROM test_orders WHERE order_id=? AND created_by=? AND facility_id=?",
        (order_id, staff.staff_id, staff.facility_id),
    ).fetchone()
    if order is None:
        deny(404, "ORDER_NOT_FOUND", "Order not found in this clinician's workflow.")
    grant = authorize_order(connection, staff, order["patient_id"], now)
    return order, grant


def decision_response(row):
    return DecisionResponse(
        decision_id=row["decision_id"],
        order_id=row["order_id"],
        result_id=row["result_id"],
        outcome=row["outcome"],
        reason=row["reason"],
        otherwise_planned=bool(row["otherwise_planned"]) if row["otherwise_planned"] is not None else None,
        repeat_order_performed=bool(row["repeat_order_performed"])
        if row["repeat_order_performed"] is not None
        else None,
        standalone_collection_avoided=bool(row["standalone_collection_avoided"]),
        decided_at=iso(row["decided_at"]),
        actor_id=row["actor_id"],
        facility_id=row["facility_id"],
        active=bool(row["active"]),
        previous_decision_id=row["previous_decision_id"],
        impact=json.loads(row["impact_json"]),
    )


def get_decision(connection, decision_id):
    row = connection.execute("SELECT * FROM decisions WHERE decision_id=?", (decision_id,)).fetchone()
    if row is None:
        deny(404, "DECISION_NOT_FOUND", "Decision not found.")
    return row


def persist_decision(connection, payload, order, grant, staff, now, registry, previous=None):
    evidence = None
    if payload.result_id:
        record = connection.execute(
            "SELECT * FROM diagnostic_results WHERE result_id=? AND patient_id=?",
            (payload.result_id, order["patient_id"]),
        ).fetchone()
        if record is None:
            deny(404, "RESULT_NOT_FOUND", "Reviewed result is not in this patient's authorized history.")
        evidence = {
            "record_id": record["result_id"],
            "provenance_ref": record["provenance_ref"],
            "verification_status": record["verification_status"],
        }
        if payload.outcome == "REUSED_PRIOR_RESULT":
            if record["verification_status"] != "VERIFIED":
                deny(409, "UNVERIFIED_RESULT", "An unverified result cannot count as confirmed reuse.")
            candidate = connection.execute(
                "SELECT * FROM matched_candidates WHERE order_id=? AND result_id=? AND actor_id=?",
                (order["order_id"], payload.result_id, staff.staff_id),
            ).fetchone()
            if candidate is None:
                deny(
                    409,
                    "MATCH_REVIEW_REQUIRED",
                    "Retrieve an authorized historical match before recording reuse.",
                )
            evidence["match"] = json.loads(candidate["evidence_json"])
            evidence["match_grant_id"] = candidate["grant_id"]
            evidence["matched_at"] = candidate["matched_at"]
    decision_id = "dec_" + secrets.token_hex(16)
    snapshot = registry.snapshot(order, payload)
    connection.execute(
        "INSERT INTO decisions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            decision_id,
            order["order_id"],
            payload.result_id,
            staff.staff_id,
            staff.facility_id,
            grant["grant_id"],
            payload.outcome,
            payload.reason,
            payload.otherwise_planned,
            payload.repeat_order_performed,
            int(payload.standalone_collection_avoided),
            now,
            1,
            previous,
            json.dumps(evidence) if evidence else None,
            json.dumps(snapshot),
        ),
    )
    connection.execute("UPDATE test_orders SET status='DECIDED' WHERE order_id=?", (order["order_id"],))
    audit(connection, staff, "CLINICIAN_DECISION_RECORDED", decision_id, now)
    return decision_response(get_decision(connection, decision_id))


def decisions_router(database: Database, current_staff: Callable, clock: Callable, registry: ImpactRegistry):
    router = APIRouter(tags=["Clinician decisions and impact"])

    @router.post(
        "/decisions", response_model=DecisionResponse, response_model_exclude_none=True, status_code=201
    )
    def create(
        payload: DecisionInput,
        staff: Staff = Depends(current_staff),
        idempotency_key: str = Header(..., min_length=1, max_length=128),
    ):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            order, grant = owned_order(connection, payload.order_id, staff, now)
            fingerprint = payload_hash(payload, staff)
            prior = replay(connection, staff, "decisions", idempotency_key, fingerprint)
            if prior is not None:
                return decision_response(get_decision(connection, prior["decision_id"]))
            existing = connection.execute(
                "SELECT * FROM decisions WHERE order_id=? AND active=1", (payload.order_id,)
            ).fetchone()
            if existing is not None:
                raise HTTPException(
                    409,
                    {
                        "code": "ALREADY_DECIDED",
                        "message": "Use correction or reversal for an existing decision.",
                        "existing_decision": decision_response(existing).model_dump(
                            mode="json", exclude_none=True
                        ),
                    },
                )
            result = persist_decision(connection, payload, order, grant, staff, now, registry)
            remember(connection, staff, "decisions", idempotency_key, fingerprint, result)
            return result

    @router.get("/decisions/{decision_id}", response_model=DecisionResponse, response_model_exclude_none=True)
    def get(decision_id: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = get_decision(connection, decision_id)
            owned_order(connection, row["order_id"], staff, int(clock()))
            audit(connection, staff, "CLINICIAN_DECISION_READ", decision_id, int(clock()))
            return decision_response(row)

    @router.get("/orders/{order_id}/decisions")
    def history(order_id: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            owned_order(connection, order_id, staff, int(clock()))
            rows = connection.execute(
                "SELECT * FROM decisions WHERE order_id=? ORDER BY decided_at,rowid", (order_id,)
            ).fetchall()
            changes = connection.execute(
                "SELECT c.* FROM decision_changes c JOIN decisions d ON d.decision_id=c.decision_id WHERE d.order_id=? ORDER BY c.changed_at,c.rowid",
                (order_id,),
            ).fetchall()
            audit(connection, staff, "CLINICIAN_DECISION_HISTORY_READ", order_id, int(clock()))
            return {
                "decisions": [
                    decision_response(row).model_dump(mode="json", exclude_none=True) for row in rows
                ],
                "changes": [dict(row) for row in changes],
            }

    @router.post(
        "/decisions/{decision_id}/correct",
        response_model=DecisionResponse,
        response_model_exclude_none=True,
        status_code=201,
    )
    def correct(
        decision_id: str,
        payload: CorrectionInput,
        staff: Staff = Depends(current_staff),
        idempotency_key: str = Header(..., min_length=1, max_length=128),
    ):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            row = get_decision(connection, decision_id)
            order, grant = owned_order(connection, row["order_id"], staff, now)
            if payload.decision.order_id != row["order_id"]:
                deny(409, "ORDER_INPUT_CONFLICT", "A correction cannot change the original order.")
            operation = "correct:" + decision_id
            fingerprint = payload_hash(payload, staff)
            prior = replay(connection, staff, operation, idempotency_key, fingerprint)
            if prior is not None:
                return decision_response(get_decision(connection, prior["decision_id"]))
            if not row["active"]:
                deny(409, "DECISION_INACTIVE", "This decision has already been corrected or reversed.")
            connection.execute("UPDATE decisions SET active=0 WHERE decision_id=?", (decision_id,))
            # Validation and replacement share this transaction: a failed correction rolls back
            # the old decision's deactivation and leaves its totals unchanged.
            result = persist_decision(
                connection, payload.decision, order, grant, staff, now, registry, previous=decision_id
            )
            change_id = "chg_" + secrets.token_hex(16)
            connection.execute(
                "INSERT INTO decision_changes VALUES (?,?,?,?,?,?,?)",
                (
                    change_id,
                    decision_id,
                    result.decision_id,
                    "CORRECTED",
                    payload.reason,
                    staff.staff_id,
                    now,
                ),
            )
            audit(connection, staff, "CLINICIAN_DECISION_CORRECTED", decision_id, now)
            remember(connection, staff, operation, idempotency_key, fingerprint, result)
            return result

    @router.post("/decisions/{decision_id}/reverse", response_model=ReversalResponse)
    def reverse(
        decision_id: str,
        payload: ReversalInput,
        staff: Staff = Depends(current_staff),
        idempotency_key: str = Header(..., min_length=1, max_length=128),
    ):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            row = get_decision(connection, decision_id)
            owned_order(connection, row["order_id"], staff, now)
            operation = "reverse:" + decision_id
            fingerprint = payload_hash(payload, staff)
            prior = replay(connection, staff, operation, idempotency_key, fingerprint)
            if prior is not None:
                return prior
            if not row["active"]:
                deny(409, "DECISION_INACTIVE", "This decision has already been corrected or reversed.")
            connection.execute("UPDATE decisions SET active=0 WHERE decision_id=?", (decision_id,))
            connection.execute(
                "UPDATE test_orders SET status='PROPOSED' WHERE order_id=?", (row["order_id"],)
            )
            connection.execute("DELETE FROM matched_candidates WHERE order_id=?", (row["order_id"],))
            change_id = "chg_" + secrets.token_hex(16)
            connection.execute(
                "INSERT INTO decision_changes VALUES (?,?,NULL,'REVERSED',?,?,?)",
                (change_id, decision_id, payload.reason, staff.staff_id, now),
            )
            audit(connection, staff, "CLINICIAN_DECISION_REVERSED", decision_id, now)
            result = ReversalResponse(change_id=change_id, decision_id=decision_id)
            remember(connection, staff, operation, idempotency_key, fingerprint, result)
            return result

    @router.get("/impact", response_model=ImpactResponse)
    def impact(staff: Staff = Depends(current_staff)):
        if staff.role not in {"CLINICIAN", "FACILITY_ADMIN"}:
            deny(403, "ROLE_FORBIDDEN", "This role cannot view facility impact.")
        with database.connect() as connection:
            # Facility is taken from the authenticated staff, never caller filters.
            result = aggregate_impact(connection, staff.facility_id, int(clock()))
            audit(connection, staff, "FACILITY_IMPACT_READ", staff.facility_id, int(clock()))
            return result

    return router
