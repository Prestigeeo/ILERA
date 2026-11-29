"""Authoritative encounter/results storage and role-filtered historical record access."""

import hashlib
import json
import secrets
from collections.abc import Callable
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Header

from ilera_core.authorization import active_grant, require_patient_access
from ilera_core.clinical_schemas import (
    Demographics,
    EncounterInput,
    EncounterResponse,
    PatientSummaryResponse,
    ResultInput,
    ResultResponse,
)
from ilera_core.db import Database
from ilera_core.identity import audit, deny, iso, patient_row
from ilera_core.schemas import Staff


def payload_hash(payload, staff: Staff):
    raw = json.dumps(
        {"payload": payload.model_dump(mode="json"), "facility": staff.facility_id, "role": staff.role},
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(raw.encode()).hexdigest()


def replay(connection, staff: Staff, operation: str, key: str | None, fingerprint: str):
    if key is None:
        return None
    row = connection.execute(
        "SELECT * FROM write_requests WHERE actor_id=? AND operation=? AND request_key=?",
        (staff.staff_id, operation, key),
    ).fetchone()
    if row is None:
        return None
    if row["payload_hash"] != fingerprint:
        deny(409, "IDEMPOTENCY_CONFLICT", "This request key was already used with different data.")
    return json.loads(row["response_json"])


def remember(connection, staff: Staff, operation: str, key: str | None, fingerprint: str, result):
    if key is not None:
        connection.execute(
            "INSERT INTO write_requests VALUES (?,?,?,?,?)",
            (staff.staff_id, operation, key, fingerprint, result.model_dump_json()),
        )


def result_response(row):
    return ResultResponse(
        result_id=row["result_id"],
        patient_id=row["patient_id"],
        encounter_id=row["encounter_id"],
        test_code=row["test_code"],
        display_name=row["display_name"],
        date=row["collection_date"],
        value=row["value"],
        unit=row["unit"],
        specimen=row["specimen"],
        report=row["report"],
        source=row["source_name"],
        source_facility_id=row["facility_id"],
        recorded_by=row["recorded_by"],
        recorded_at=iso(row["recorded_at"]),
        provenance_ref=row["provenance_ref"],
        verification_status=row["verification_status"],
        verification_method="STAFF_ATTESTATION_SYNTHETIC" if row["attested"] else "UNVERIFIED",
    )


def clinical_router(database: Database, current_staff: Callable, clock: Callable):
    router = APIRouter(tags=["Encounters and diagnostic records"])

    @router.post(
        "/encounters", response_model=EncounterResponse, response_model_exclude_none=True, status_code=201
    )
    def create_encounter(
        payload: EncounterInput,
        staff: Staff = Depends(current_staff),
        idempotency_key: str | None = Header(None, min_length=1, max_length=128),
    ):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            grant = require_patient_access(
                connection,
                staff,
                payload.patient_id,
                "DEMOGRAPHICS",
                now,
                allowed_roles={"REGISTRATION_CLERK", "CLINICIAN"},
            )
            patient_row(connection, payload.patient_id)
            fingerprint = payload_hash(payload, staff)
            prior = replay(connection, staff, "encounters", idempotency_key, fingerprint)
            if prior is not None:
                return prior
            encounter_id = "enc_" + secrets.token_hex(16)
            connection.execute(
                "INSERT INTO encounters VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (
                    encounter_id,
                    payload.patient_id,
                    staff.facility_id,
                    staff.staff_id,
                    grant["grant_id"],
                    payload.visit_type,
                    payload.department,
                    payload.presenting_complaint,
                    now,
                    payload.registration_duration_seconds,
                    payload.registration_mode,
                ),
            )
            result = EncounterResponse(
                encounter_id=encounter_id,
                facility_id=staff.facility_id,
                created_at=iso(now),
                **payload.model_dump(),
            )
            audit(connection, staff, "ENCOUNTER_CREATED", encounter_id, now)
            remember(connection, staff, "encounters", idempotency_key, fingerprint, result)
            return result

    @router.post("/results", response_model=ResultResponse, response_model_exclude_none=True, status_code=201)
    def submit_result(
        payload: ResultInput,
        staff: Staff = Depends(current_staff),
        idempotency_key: str | None = Header(None, min_length=1, max_length=128),
    ):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            grant = require_patient_access(
                connection,
                staff,
                payload.patient_id,
                "DIAGNOSTIC_RESULTS",
                now,
                allowed_roles={"LAB_PERSONNEL"},
                purpose="Result entry",
            )
            if payload.date > datetime.fromtimestamp(now, UTC).date():
                deny(422, "VALIDATION_ERROR", "Collection date cannot be in the future.")
            encounter = connection.execute(
                "SELECT encounter_id FROM encounters WHERE encounter_id=? AND patient_id=? AND facility_id=?",
                (payload.encounter_id, payload.patient_id, staff.facility_id),
            ).fetchone()
            if encounter is None:
                deny(404, "ENCOUNTER_NOT_FOUND", "No encounter matches this patient and facility.")
            fingerprint = payload_hash(payload, staff)
            prior = replay(connection, staff, "results", idempotency_key, fingerprint)
            if prior is not None:
                return prior
            result_id = "res_" + secrets.token_hex(16)
            connection.execute(
                "INSERT INTO diagnostic_results VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    result_id,
                    payload.patient_id,
                    payload.encounter_id,
                    staff.facility_id,
                    staff.facility_name,
                    staff.staff_id,
                    grant["grant_id"],
                    payload.test_code,
                    payload.display_name,
                    payload.date.isoformat(),
                    payload.value,
                    payload.unit,
                    payload.specimen,
                    payload.report,
                    int(payload.attested),
                    "VERIFIED" if payload.attested else "UNVERIFIED",
                    now,
                    "prov_" + secrets.token_hex(16),
                ),
            )
            result = result_response(
                connection.execute(
                    "SELECT * FROM diagnostic_results WHERE result_id=?", (result_id,)
                ).fetchone()
            )
            audit(connection, staff, "DIAGNOSTIC_RESULT_RECORDED", result_id, now)
            remember(connection, staff, "results", idempotency_key, fingerprint, result)
            return result

    @router.get(
        "/patients/{patient_id}/summary",
        response_model=PatientSummaryResponse,
        response_model_exclude_none=True,
    )
    def patient_summary(patient_id: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            now = int(clock())
            if staff.role not in {"REGISTRATION_CLERK", "CLINICIAN", "LAB_PERSONNEL"}:
                deny(403, "ROLE_FORBIDDEN", "Role cannot retrieve patient information.")
            grant = active_grant(connection, staff, patient_id, now)
            if grant is None:
                deny(403, "PATIENT_ACCESS_REQUIRED", "An active patient grant is required.")
            scopes = json.loads(grant["scope"])
            can_demographics = "DEMOGRAPHICS" in scopes
            can_results = staff.role == "CLINICIAN" and "DIAGNOSTIC_RESULTS" in scopes
            if not can_demographics and not can_results:
                deny(403, "INSUFFICIENT_SCOPE", "This grant does not permit a patient summary read.")
            patient = patient_row(connection, patient_id)
            demographics = None
            if can_demographics:
                demographics = Demographics(
                    **{k: patient[k] for k in ("name", "dob", "sex", "phone", "address")}
                )
            results = []
            missing = []
            if can_results:
                rows = connection.execute(
                    "SELECT * FROM diagnostic_results WHERE patient_id=? ORDER BY collection_date DESC,recorded_at DESC,result_id LIMIT 101",
                    (patient_id,),
                ).fetchall()
                results = [result_response(row) for row in rows[:100]]
                if len(rows) > 100:
                    missing.append(
                        "Only the latest 100 authorized results are shown; older records remain stored."
                    )
                if not rows:
                    missing.append("No diagnostic results are recorded in the authorized patient history.")
                audit(connection, staff, "CLINICAL_HISTORY_READ", patient_id, now)
            else:
                missing.append("Diagnostic history is not included for this role or grant scope.")
                audit(connection, staff, "DEMOGRAPHIC_SUMMARY_READ", patient_id, now)
            return PatientSummaryResponse(
                patient_id=patient_id, demographics=demographics, results=results, missing_information=missing
            )

    @router.get("/results/{result_id}", response_model=ResultResponse, response_model_exclude_none=True)
    def get_result(result_id: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            if staff.role != "CLINICIAN":
                deny(403, "ROLE_FORBIDDEN", "Only clinicians may retrieve diagnostic history.")
            row = connection.execute(
                "SELECT * FROM diagnostic_results WHERE result_id=?", (result_id,)
            ).fetchone()
            if row is None:
                deny(404, "RESULT_NOT_FOUND", "Result not found.")
            require_patient_access(
                connection,
                staff,
                row["patient_id"],
                "DIAGNOSTIC_RESULTS",
                int(clock()),
                allowed_roles={"CLINICIAN"},
                purpose="Diagnostic review",
            )
            audit(connection, staff, "DIAGNOSTIC_RESULT_READ", result_id, int(clock()))
            return result_response(row)

    return router
