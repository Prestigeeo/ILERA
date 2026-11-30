"""Persistent enrollment and card lifecycle; scans never grant clinical access."""

import secrets
import unicodedata
from collections.abc import Callable
from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query

from ilera_core.authorization import require_patient_access
from ilera_core.db import Database
from ilera_core.identity_schemas import (
    CardInput,
    CardResponse,
    EmergencySearchCandidate,
    EnrollmentInput,
    MinimalIdentity,
    PatientResponse,
    RevokeInput,
)
from ilera_core.schemas import Staff

# Card management and enrollment are strictly registration-clerk roles only.
# FACILITY_ADMIN has no patient-facing access — governance data comes from aggregate endpoints.
# LAB_PERSONNEL receives patient Health IDs directly and must request an active Result entry grant.
MANAGERS = {"REGISTRATION_CLERK"}
LOOKUP_ROLES = MANAGERS | {"CLINICIAN"}


def deny(status: int, code: str, message: str):
    raise HTTPException(status, {"code": code, "message": message})


def iso(timestamp: int) -> str:
    return datetime.fromtimestamp(timestamp, UTC).isoformat()


def normalize_name(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def new_health_id(connection) -> str:
    # Preserve the frontend's manual-entry format; IDs are identifiers, not credentials.
    for _ in range(10):
        suffix = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))
        candidate = f"ILR-{suffix[:4]}-{suffix[4:]}"
        if connection.execute("SELECT 1 FROM patients WHERE patient_id=?", (candidate,)).fetchone() is None:
            return candidate
    deny(503, "IDENTITY_ALLOCATION_UNAVAILABLE", "Could not allocate a health ID. Try again.")


def audit(connection, staff: Staff, action: str, target: str, now: int):
    connection.execute(
        "INSERT INTO audit_events (event_id,actor_id,facility_id,action,occurred_at,target_ref) VALUES (?,?,?,?,?,?)",
        (secrets.token_hex(16), staff.staff_id, staff.facility_id, action, now, target),
    )


def patient_row(connection, patient_id: str):
    row = connection.execute("SELECT * FROM patients WHERE patient_id=?", (patient_id,)).fetchone()
    if row is None:
        deny(404, "PATIENT_NOT_FOUND", "Patient not found.")
    return row


def require_manager(staff: Staff, patient=None):
    if staff.role not in MANAGERS:
        deny(403, "ROLE_FORBIDDEN", "Only registration clerks may manage patient identity and cards.")
    # Card administration remains at the enrolling facility. Demographic sharing has
    # its own grant checks; a demographic grant does not authorize card replacement.
    if patient is not None and patient["enrollment_facility_id"] != staff.facility_id:
        deny(403, "PATIENT_ACCESS_REQUIRED", "Patient authorization is required at this facility.")


def card_rows(connection, patient_id: str):
    return connection.execute(
        "SELECT c.*, f.name AS issuer_facility FROM cards c JOIN facilities f "
        "ON f.facility_id=c.issuer_facility_id WHERE c.patient_id=? ORDER BY c.sequence DESC",
        (patient_id,),
    ).fetchall()


def card_fields(connection, patient):
    cards = card_rows(connection, patient["patient_id"])
    if not cards:
        issuer = connection.execute(
            "SELECT name FROM facilities WHERE facility_id=?", (patient["enrollment_facility_id"],)
        ).fetchone()[0]
        # Existing frontend uses empty card_ref to represent 'not issued'.
        return {
            "card_ref": "",
            "card_status": "ACTIVE",
            "issued_at": iso(patient["enrolled_at"]),
            "issuer_facility": issuer,
            "card_history": [],
        }
    latest = cards[0]
    return {
        "card_ref": latest["card_ref"],
        "card_status": latest["status"],
        "issued_at": iso(latest["issued_at"]),
        "issuer_facility": latest["issuer_facility"],
        "card_history": [
            {
                "card_ref": c["card_ref"],
                "status": c["status"],
                "issued_at": iso(c["issued_at"]),
                "revoked_at": iso(c["revoked_at"]) if c["revoked_at"] is not None else None,
                "issuer_facility": c["issuer_facility"],
            }
            for c in cards
        ],
    }


def full_patient(connection, patient):
    keys = patient.keys()
    return PatientResponse(
        **{
            key: patient[key]
            for key in ("patient_id", "name", "dob", "sex", "phone", "address", "next_of_kin")
        },
        face_photo_data=patient["face_photo_data"] if "face_photo_data" in keys else None,
        biometric_hash=patient["biometric_hash"] if "biometric_hash" in keys else None,
        biometric_finger=patient["biometric_finger"] if "biometric_finger" in keys else None,
        **card_fields(connection, patient),
    )


def card_response(connection, patient):
    fields = card_fields(connection, patient)
    return CardResponse(patient_id=patient["patient_id"], qr_payload=fields["card_ref"], **fields)


def insert_card(connection, patient_id: str, staff: Staff, now: int, replaces: str | None = None):
    connection.execute(
        "INSERT INTO cards (card_ref,patient_id,status,issued_at,issuer_facility_id,issued_by,replaces_card_ref) "
        "VALUES (?,?,?,?,?,?,?)",
        (
            "crd_" + secrets.token_urlsafe(24),
            patient_id,
            "REISSUED" if replaces else "ACTIVE",
            now,
            staff.facility_id,
            staff.staff_id,
            replaces,
        ),
    )


def identity_router(database: Database, current_staff: Callable, clock: Callable) -> APIRouter:
    router = APIRouter(tags=["Patient identity and cards"])

    @router.post("/patients", response_model=PatientResponse, status_code=201)
    def enroll(payload: EnrollmentInput, staff: Staff = Depends(current_staff)):
        require_manager(staff)
        now = int(clock())
        if payload.dob > datetime.fromtimestamp(now, UTC).date():
            deny(422, "VALIDATION_ERROR", "Date of birth cannot be in the future.")
        normalized = normalize_name(payload.name)
        phone = "".join(c for c in payload.phone if c.isdecimal())
        if len(phone) < 7:
            deny(422, "VALIDATION_ERROR", "Phone number must include at least seven digits.")
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            duplicates = connection.execute(
                "SELECT patient_id,name,dob FROM patients WHERE dob=? AND (normalized_name=? OR normalized_phone=?) LIMIT 10",
                (payload.dob.isoformat(), normalized, phone),
            ).fetchall()
            if duplicates and not payload.override_duplicate:
                raise HTTPException(
                    409,
                    {
                        "code": "DUPLICATE_PATIENT",
                        "message": "Review possible duplicate enrollment.",
                        "duplicates": [
                            {
                                "patient_id": r["patient_id"],
                                "masked_id": "ILR-…" + r["patient_id"][-4:],
                                "name": r["name"],
                                "dob": r["dob"],
                            }
                            for r in duplicates
                        ],
                    },
                )
            patient_id = new_health_id(connection)
            connection.execute(
                "INSERT INTO patients "
                "(patient_id,name,normalized_name,dob,sex,phone,normalized_phone,address,next_of_kin,"
                "enrollment_facility_id,enrolled_by,enrolled_at,duplicate_override_reason,"
                "face_photo_data,biometric_hash,biometric_finger) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    patient_id,
                    payload.name,
                    normalized,
                    payload.dob.isoformat(),
                    payload.sex,
                    payload.phone,
                    phone,
                    payload.address,
                    payload.next_of_kin,
                    staff.facility_id,
                    staff.staff_id,
                    now,
                    payload.duplicate_override_reason if payload.override_duplicate else None,
                    payload.face_photo_data,
                    payload.biometric_hash,
                    payload.biometric_finger,
                ),
            )
            audit(connection, staff, "PATIENT_ENROLLED", patient_id, now)
            if payload.override_duplicate:
                audit(connection, staff, "DUPLICATE_REVIEW_OVERRIDE", patient_id, now)
            return full_patient(connection, patient_row(connection, patient_id))

    # Must precede /patients/{patient_id} so 'resolve' is never treated as an ID.
    @router.get("/patients/resolve", response_model=MinimalIdentity)
    def resolve(
        card_ref: str | None = Query(None, min_length=1, max_length=128),
        health_id: str | None = Query(None, min_length=1, max_length=64),
        staff: Staff = Depends(current_staff),
    ):
        if staff.role not in LOOKUP_ROLES:
            deny(403, "ROLE_FORBIDDEN", "This role cannot perform identity lookup.")
        if (card_ref is None) == (health_id is None):
            deny(422, "VALIDATION_ERROR", "Supply exactly one card reference or health ID.")
        with database.connect() as connection:
            if card_ref is not None:
                card = connection.execute(
                    "SELECT patient_id,status FROM cards WHERE card_ref=?", (card_ref,)
                ).fetchone()
                if card is None:
                    deny(404, "CARD_NOT_FOUND", "Card not found.")
                if card["status"] == "REVOKED":
                    deny(403, "CARD_REVOKED", "This card has been revoked.")
                patient = patient_row(connection, card["patient_id"])
            else:
                patient = patient_row(connection, health_id.strip().upper())
            today = datetime.fromtimestamp(clock(), UTC).date()
            dob = date.fromisoformat(patient["dob"])
            age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
            band = "0–17" if age < 18 else "18–39" if age < 40 else "40–64" if age < 65 else "65+"
            fields = card_fields(connection, patient)
            fields.pop("card_history")
            audit(connection, staff, "PATIENT_IDENTITY_RESOLVED", patient["patient_id"], int(clock()))
            return MinimalIdentity(
                patient_id=patient["patient_id"], name=patient["name"], age_band=band, **fields
            )

    @router.get(
        "/patients/emergency-search",
        response_model=list[EmergencySearchCandidate],
        response_model_exclude_none=True,
    )
    def emergency_search(
        q: str = Query(..., min_length=2, max_length=120),
        dob: date | None = Query(default=None),
        staff: Staff = Depends(current_staff),
    ):
        if staff.role != "CLINICIAN":
            deny(403, "ROLE_FORBIDDEN", "Only clinicians may perform emergency patient lookup.")
        norm_q = normalize_name(q)
        digits = "".join(c for c in q if c.isdecimal())
        with database.connect() as connection:
            clauses = []
            values: list[str] = []
            name_or_phone = ["instr(p.normalized_name, ?) > 0"]
            values.append(norm_q)
            if len(digits) >= 4:
                name_or_phone.append("instr(p.normalized_phone, ?) > 0")
                values.append(digits)
            clauses.append("(" + " OR ".join(name_or_phone) + ")")
            if dob is not None:
                clauses.append("p.dob = ?")
                values.append(dob.isoformat())
            rows = connection.execute(
                "SELECT p.*, f.name AS issuer_facility FROM patients p "
                "JOIN facilities f ON f.facility_id = p.enrollment_facility_id "
                "WHERE " + " AND ".join(clauses) + " ORDER BY p.enrolled_at DESC LIMIT 10",
                tuple(values),
            ).fetchall()
            today = datetime.fromtimestamp(clock(), UTC).date()
            candidates = []
            for row in rows:
                p_dob = date.fromisoformat(row["dob"])
                age = today.year - p_dob.year - ((today.month, today.day) < (p_dob.month, p_dob.day))
                band = "0–17" if age < 18 else "18–39" if age < 40 else "40–64" if age < 65 else "65+"
                keys = row.keys()
                candidates.append(
                    EmergencySearchCandidate(
                        patient_id=row["patient_id"],
                        masked_id="ILR-****" + row["patient_id"][-4:],
                        name=row["name"],
                        age_band=band,
                        issuer_facility=row["issuer_facility"],
                        face_photo_data=row["face_photo_data"] if "face_photo_data" in keys else None,
                    )
                )
            audit(connection, staff, "EMERGENCY_PATIENT_SEARCH", staff.facility_id, int(clock()))
            return candidates

    @router.get("/patients/{patient_id}", response_model=PatientResponse)
    def get_patient(patient_id: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            require_patient_access(
                connection,
                staff,
                patient_id,
                "DEMOGRAPHICS",
                int(clock()),
                allowed_roles={"REGISTRATION_CLERK", "CLINICIAN", "LAB_PERSONNEL"},
            )
            patient = patient_row(connection, patient_id)
            audit(connection, staff, "PATIENT_DEMOGRAPHICS_READ", patient_id, int(clock()))
            return full_patient(connection, patient)

    @router.post("/cards", response_model=CardResponse)
    def issue(payload: CardInput, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            patient = patient_row(connection, payload.patient_id)
            require_manager(staff, patient)
            cards = card_rows(connection, payload.patient_id)
            if cards and cards[0]["status"] == "REVOKED":
                deny(409, "CARD_REISSUE_REQUIRED", "Use the revoked card's reissue endpoint.")
            if not cards:
                insert_card(connection, payload.patient_id, staff, int(clock()))
                audit(connection, staff, "CARD_ISSUED", payload.patient_id, int(clock()))
            # Repeated first-issue calls return the same current card, never rotate it.
            return card_response(connection, patient)

    @router.post("/cards/{card_ref}/revoke", response_model=CardResponse)
    def revoke(card_ref: str, payload: RevokeInput, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            card = connection.execute("SELECT * FROM cards WHERE card_ref=?", (card_ref,)).fetchone()
            if card is None:
                deny(404, "CARD_NOT_FOUND", "Card not found.")
            patient = patient_row(connection, card["patient_id"])
            require_manager(staff, patient)
            if card_rows(connection, patient["patient_id"])[0]["card_ref"] != card_ref:
                deny(409, "CARD_SUPERSEDED", "This card has already been replaced.")
            if card["status"] != "REVOKED":
                now = int(clock())
                connection.execute(
                    "UPDATE cards SET status='REVOKED',revoked_at=?,revoked_by=?,revocation_reason=? WHERE card_ref=?",
                    (now, staff.staff_id, payload.reason, card_ref),
                )
                audit(connection, staff, "CARD_REVOKED", patient["patient_id"], now)
            return card_response(connection, patient)

    @router.post("/cards/{card_ref}/reissue", response_model=CardResponse)
    def reissue(card_ref: str, staff: Staff = Depends(current_staff)):
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            card = connection.execute("SELECT * FROM cards WHERE card_ref=?", (card_ref,)).fetchone()
            if card is None:
                deny(404, "CARD_NOT_FOUND", "Card not found.")
            patient = patient_row(connection, card["patient_id"])
            require_manager(staff, patient)
            cards = card_rows(connection, patient["patient_id"])
            if cards[0]["replaces_card_ref"] == card_ref and cards[0]["status"] != "REVOKED":
                return card_response(connection, patient)
            if cards[0]["card_ref"] != card_ref:
                deny(409, "CARD_SUPERSEDED", "This card has already been replaced.")
            if card["status"] != "REVOKED":
                deny(409, "CARD_NOT_REVOKED", "Revoke the existing card before replacement.")
            insert_card(connection, patient["patient_id"], staff, int(clock()), replaces=card_ref)
            audit(connection, staff, "CARD_REISSUED", patient["patient_id"], int(clock()))
            return card_response(connection, patient)

    return router
