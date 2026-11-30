"""Persist orders and match only authoritative, authorized diagnostic history."""

import secrets
from collections.abc import Callable

from fastapi import APIRouter, Depends, Header, Request
from pydantic import ValidationError

from ilera_core.authorization import require_patient_access
from ilera_core.clinical import payload_hash, remember, replay
from ilera_core.db import Database
from ilera_core.identity import audit, deny, iso
from ilera_core.intelligence import IntelligenceClient, IntelligenceUnavailable
from ilera_core.order_schemas import (
    MatchCandidate,
    MatchInput,
    MatchResponse,
    OrderInput,
    OrderResponse,
    ServiceMatchResponse,
)
from ilera_core.schemas import Staff


def authorize_order(connection, staff, patient_id, now):
    return require_patient_access(
        connection,
        staff,
        patient_id,
        "DIAGNOSTIC_RESULTS",
        now,
        allowed_roles={"CLINICIAN"},
        purpose="Diagnostic review",
    )


def unavailable():
    return MatchResponse(
        status="SERVICE_UNAVAILABLE",
        candidates=[],
        message="Intelligence matching is unavailable. Continue the manual clinical workflow; no order was cancelled.",
    )


def orders_router(
    database: Database, current_staff: Callable, clock: Callable, intelligence: IntelligenceClient
):
    router = APIRouter(tags=["Orders and historical matching"])

    @router.post("/orders", response_model=OrderResponse, response_model_exclude_none=True, status_code=201)
    def create_order(
        payload: OrderInput,
        staff: Staff = Depends(current_staff),
        idempotency_key: str | None = Header(None, min_length=1, max_length=128),
    ):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            grant = authorize_order(connection, staff, payload.patient_id, now)
            encounter = connection.execute(
                "SELECT encounter_id FROM encounters WHERE encounter_id=? AND patient_id=? AND facility_id=?",
                (payload.encounter_id, payload.patient_id, staff.facility_id),
            ).fetchone()
            if encounter is None:
                deny(404, "ENCOUNTER_NOT_FOUND", "No encounter matches this patient and facility.")
            fingerprint = payload_hash(payload, staff)
            prior = replay(connection, staff, "orders", idempotency_key, fingerprint)
            if prior is not None:
                return prior
            order_id = "ord_" + secrets.token_hex(16)
            connection.execute(
                "INSERT INTO test_orders VALUES (?,?,?,?,?,?,?,?,?,?,'PROPOSED',?)",
                (
                    order_id,
                    payload.patient_id,
                    payload.encounter_id,
                    staff.facility_id,
                    staff.staff_id,
                    grant["grant_id"],
                    payload.test_code,
                    payload.test_name,
                    payload.specimen,
                    payload.indication,
                    now,
                ),
            )
            result = OrderResponse(**payload.model_dump(), order_id=order_id, created_at=iso(now))
            audit(connection, staff, "TEST_ORDER_PROPOSED", order_id, now)
            remember(connection, staff, "orders", idempotency_key, fingerprint, result)
            return result

    @router.post("/intelligence/match", response_model=MatchResponse)
    def match(payload: MatchInput, request: Request, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            grant = dict(authorize_order(connection, staff, payload.patient_id, now))
            order = connection.execute(
                "SELECT * FROM test_orders WHERE order_id=? AND patient_id=? AND facility_id=? AND created_by=?",
                (payload.order_id, payload.patient_id, staff.facility_id, staff.staff_id),
            ).fetchone()
            if order is None:
                deny(404, "ORDER_NOT_FOUND", "Order not found in this clinician's patient workflow.")
            if order["status"] != "PROPOSED":
                deny(409, "ORDER_ALREADY_DECIDED", "This order already has a recorded decision.")
            for field in ("test_code", "test_name", "specimen", "indication"):
                if field in payload.model_fields_set and getattr(payload, field) != order[field]:
                    deny(409, "ORDER_INPUT_CONFLICT", "Matching input must agree with the persisted order.")
            rows = connection.execute(
                "SELECT * FROM diagnostic_results WHERE patient_id=? ORDER BY collection_date DESC,recorded_at DESC,result_id LIMIT 501",
                (payload.patient_id,),
            ).fetchall()
            if len(rows) > 500:
                return MatchResponse(
                    status="INSUFFICIENT_CONTEXT",
                    candidates=[],
                    message="Patient history exceeds the demo matching limit of 500 records; manual review is required.",
                )
            records = {row["result_id"]: dict(row) for row in rows}
            service_records = []
            for row in rows:
                # Do not silently truncate a medical result to fit the intelligence contract.
                if (
                    len(row["test_code"]) > 64
                    or len(row["value"]) > 512
                    or len(row["unit"]) > 64
                    or len(row["specimen"] or "") > 128
                ):
                    return MatchResponse(
                        status="INSUFFICIENT_CONTEXT",
                        candidates=[],
                        message="A stored result exceeds the matching contract limits; manual review is required.",
                    )
                service_records.append(
                    {
                        "record_id": row["result_id"],
                        "patient_ref": row["patient_id"],
                        "encounter_ref": row["encounter_id"],
                        "source_facility_id": row["facility_id"],
                        "source_facility_name": row["source_name"],
                        "test_name": row["display_name"],
                        "terminology_code": row["test_code"],
                        "specimen": row["specimen"],
                        "result_value": row["value"] or None,
                        "result_unit": row["unit"] or None,
                        "collected_at": row["collection_date"] + "T00:00:00Z",
                        "issued_at": iso(row["recorded_at"]),
                        "record_status": "final",
                        "verification_status": row["verification_status"].lower(),
                        "provenance_ref": row["provenance_ref"],
                    }
                )
            request_id = "match_" + secrets.token_hex(16)
            body = {
                "request_id": request_id,
                "patient_ref": payload.patient_id,
                "encounter_ref": order["encounter_id"],
                "facility_ref": staff.facility_id,
                "request_timestamp": iso(now),
                "requested_test": {
                    "name": order["test_name"],
                    "terminology_code": order["test_code"],
                    "specimen": order["specimen"],
                    "clinical_indication": order["indication"],
                },
                "authorized_records": service_records,
            }
            audit(connection, staff, "HISTORICAL_MATCH_REQUESTED", payload.order_id, now)
        # No database lock spans the network call, allowing revocation while matching runs.
        result = unavailable()
        try:
            upstream = ServiceMatchResponse.model_validate_json(intelligence.match(body, staff, grant, now))
            if (
                upstream.request_id != request_id
                or upstream.patient_ref != payload.patient_id
                or upstream.encounter_ref != order["encounter_id"]
            ):
                raise ValueError("Response context mismatch")
            candidates = []
            seen = set()
            for candidate in upstream.candidates:
                if (
                    candidate.record_id not in records
                    or candidate.record_id in seen
                    or candidate.record_id not in candidate.evidence_refs
                    or any(ref not in records for ref in candidate.evidence_refs)
                ):
                    raise ValueError("Unauthorized or duplicated candidate")
                seen.add(candidate.record_id)
                row = records[candidate.record_id]
                method = candidate.matching_method
                match_type = (
                    "SEMANTIC"
                    if "semantic" in method
                    else "EXACT_CONCEPT"
                    if row["test_code"] == order["test_code"]
                    else "ALIAS"
                )
                candidates.append(
                    MatchCandidate(
                        result_id=candidate.record_id,
                        normalized_concept=candidate.normalized_test_name,
                        match_type=match_type,
                        similarity_score=candidate.matching_score,
                        reasons=candidate.reasons,
                        limitations=candidate.limitations
                        + [
                            "The original report issue timestamp is not captured; the matching service uses the recorded submission timestamp. Review the collection date."
                        ],
                        date=row["collection_date"],
                        source=row["source_name"],
                        verification_status=row["verification_status"],
                        value=row["value"],
                        unit=row["unit"],
                    )
                )
            if (
                upstream.status
                in {"SERVICE_UNAVAILABLE", "NO_MATCH_IN_AUTHORIZED_RECORDS", "INSUFFICIENT_CONTEXT"}
                and candidates
            ):
                raise ValueError("Inconsistent match classification")
            if (
                upstream.status
                in {"POTENTIAL_HISTORICAL_MATCH", "REVIEW_REQUIRED", "UNVERIFIED_RECORD_AVAILABLE"}
                and not candidates
            ):
                raise ValueError("Missing candidates for candidate-bearing status")
            result = MatchResponse(
                status=upstream.status, candidates=candidates, message=upstream.explanation
            )
        except (IntelligenceUnavailable, ValidationError, ValueError):
            result = unavailable()
        fresh_staff = current_staff(request)
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            current_grant = authorize_order(connection, fresh_staff, payload.patient_id, int(clock()))
            current_order = connection.execute(
                "SELECT status FROM test_orders WHERE order_id=?", (payload.order_id,)
            ).fetchone()
            if current_order is None or current_order["status"] != "PROPOSED":
                deny(
                    409,
                    "ORDER_ALREADY_DECIDED",
                    "Order changed during matching; refresh the clinical workflow.",
                )
            if (
                fresh_staff.staff_id != staff.staff_id
                or fresh_staff.facility_id != staff.facility_id
                or current_grant["grant_id"] != grant["grant_id"]
            ):
                deny(403, "ACCESS_CHANGED", "Patient access changed during matching; request again.")
            audit(
                connection, fresh_staff, "HISTORICAL_MATCH_" + result.status, payload.order_id, int(clock())
            )
            connection.execute(
                "DELETE FROM matched_candidates WHERE order_id=? AND actor_id=?",
                (payload.order_id, fresh_staff.staff_id),
            )
            for candidate in result.candidates:
                connection.execute(
                    "INSERT INTO matched_candidates VALUES (?,?,?,?,?,?)",
                    (
                        payload.order_id,
                        candidate.result_id,
                        fresh_staff.staff_id,
                        current_grant["grant_id"],
                        int(clock()),
                        candidate.model_dump_json(),
                    ),
                )
        return result

    return router
