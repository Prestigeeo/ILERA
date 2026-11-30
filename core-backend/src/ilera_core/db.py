"""Versioned SQLite schema and transactional connections for the local demo."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

MIGRATIONS = [
    """
    CREATE TABLE facilities (
        facility_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        verification_status TEXT NOT NULL CHECK(verification_status IN ('VERIFIED','UNVERIFIED'))
    );
    CREATE TABLE staff (
        staff_id TEXT PRIMARY KEY,
        facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        role TEXT NOT NULL CHECK(role IN ('REGISTRATION_CLERK','CLINICIAN','LAB_PERSONNEL','FACILITY_ADMIN')),
        password_hash TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
    );
    CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        staff_id TEXT NOT NULL REFERENCES staff(staff_id),
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER
    );
    CREATE TABLE audit_events (
        event_id TEXT PRIMARY KEY,
        actor_id TEXT REFERENCES staff(staff_id),
        facility_id TEXT REFERENCES facilities(facility_id),
        action TEXT NOT NULL,
        occurred_at INTEGER NOT NULL
    );
    CREATE TABLE login_attempts (client_hash TEXT NOT NULL, attempted_at INTEGER NOT NULL);
    CREATE INDEX login_attempt_time ON login_attempts(attempted_at);
    CREATE INDEX session_expiry ON sessions(expires_at);
    """,
    """
    CREATE TABLE patients (
        patient_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        dob TEXT NOT NULL,
        sex TEXT NOT NULL,
        phone TEXT NOT NULL,
        normalized_phone TEXT NOT NULL,
        address TEXT NOT NULL,
        next_of_kin TEXT NOT NULL DEFAULT '',
        enrollment_facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        enrolled_by TEXT NOT NULL REFERENCES staff(staff_id),
        enrolled_at INTEGER NOT NULL,
        duplicate_override_reason TEXT
    );
    CREATE INDEX patient_duplicate_name ON patients(normalized_name, dob);
    CREATE INDEX patient_duplicate_phone ON patients(normalized_phone, dob);
    CREATE TABLE cards (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        card_ref TEXT NOT NULL UNIQUE,
        patient_id TEXT NOT NULL REFERENCES patients(patient_id),
        status TEXT NOT NULL CHECK(status IN ('ACTIVE','REVOKED','REISSUED')),
        issued_at INTEGER NOT NULL,
        issuer_facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        issued_by TEXT NOT NULL REFERENCES staff(staff_id),
        revoked_at INTEGER,
        revoked_by TEXT REFERENCES staff(staff_id),
        revocation_reason TEXT,
        replaces_card_ref TEXT UNIQUE REFERENCES cards(card_ref)
    );
    CREATE UNIQUE INDEX one_live_card ON cards(patient_id) WHERE status != 'REVOKED';
    ALTER TABLE audit_events ADD COLUMN target_ref TEXT;
    """,
    """
    CREATE TABLE access_grants (
        grant_id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL REFERENCES patients(patient_id),
        facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        actor_id TEXT NOT NULL REFERENCES staff(staff_id),
        actor_role TEXT NOT NULL CHECK(actor_role IN ('REGISTRATION_CLERK','CLINICIAN','LAB_PERSONNEL')),
        scope TEXT NOT NULL,
        purpose TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('PENDING','APPROVED','DENIED','REVOKED')),
        created_at INTEGER NOT NULL,
        pending_expires_at INTEGER NOT NULL,
        expires_at INTEGER,
        approved_at INTEGER,
        ended_at INTEGER,
        simulated_otp TEXT,
        failed_attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX grant_access_lookup ON access_grants(patient_id,actor_id,facility_id,status,expires_at);
    """,
    """
    CREATE TABLE encounters (
        encounter_id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL REFERENCES patients(patient_id),
        facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        created_by TEXT NOT NULL REFERENCES staff(staff_id),
        grant_id TEXT NOT NULL REFERENCES access_grants(grant_id),
        visit_type TEXT NOT NULL,
        department TEXT NOT NULL,
        presenting_complaint TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        registration_duration_seconds REAL,
        registration_mode TEXT CHECK(registration_mode IN ('card_assisted','manual_reentry')),
        UNIQUE(encounter_id, patient_id, facility_id)
    );
    CREATE TABLE diagnostic_results (
        result_id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL REFERENCES patients(patient_id),
        encounter_id TEXT NOT NULL,
        facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        source_name TEXT NOT NULL,
        recorded_by TEXT NOT NULL REFERENCES staff(staff_id),
        grant_id TEXT NOT NULL REFERENCES access_grants(grant_id),
        test_code TEXT NOT NULL,
        display_name TEXT NOT NULL,
        collection_date TEXT NOT NULL,
        value TEXT NOT NULL,
        unit TEXT NOT NULL,
        specimen TEXT,
        report TEXT,
        attested INTEGER NOT NULL CHECK(attested IN (0,1)),
        verification_status TEXT NOT NULL CHECK(verification_status IN ('VERIFIED','UNVERIFIED')),
        recorded_at INTEGER NOT NULL,
        provenance_ref TEXT NOT NULL UNIQUE,
        FOREIGN KEY(encounter_id,patient_id,facility_id) REFERENCES encounters(encounter_id,patient_id,facility_id)
    );
    CREATE INDEX patient_results ON diagnostic_results(patient_id,collection_date,recorded_at);
    CREATE TABLE write_requests (
        actor_id TEXT NOT NULL REFERENCES staff(staff_id),
        operation TEXT NOT NULL,
        request_key TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        response_json TEXT NOT NULL,
        PRIMARY KEY(actor_id,operation,request_key)
    );
    """,
    """
    CREATE TABLE test_orders (
        order_id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL REFERENCES patients(patient_id),
        encounter_id TEXT NOT NULL,
        facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        created_by TEXT NOT NULL REFERENCES staff(staff_id),
        grant_id TEXT NOT NULL REFERENCES access_grants(grant_id),
        test_code TEXT NOT NULL,
        test_name TEXT NOT NULL,
        specimen TEXT,
        indication TEXT,
        status TEXT NOT NULL DEFAULT 'PROPOSED' CHECK(status IN ('PROPOSED','DECIDED')),
        created_at INTEGER NOT NULL,
        FOREIGN KEY(encounter_id,patient_id,facility_id) REFERENCES encounters(encounter_id,patient_id,facility_id)
    );
    CREATE INDEX patient_orders ON test_orders(patient_id,facility_id);
    """,
    """
    CREATE TABLE matched_candidates (
        order_id TEXT NOT NULL REFERENCES test_orders(order_id),
        result_id TEXT NOT NULL REFERENCES diagnostic_results(result_id),
        actor_id TEXT NOT NULL REFERENCES staff(staff_id),
        grant_id TEXT NOT NULL REFERENCES access_grants(grant_id),
        matched_at INTEGER NOT NULL,
        evidence_json TEXT NOT NULL,
        PRIMARY KEY(order_id,result_id,actor_id)
    );
    CREATE TABLE decisions (
        decision_id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES test_orders(order_id),
        result_id TEXT REFERENCES diagnostic_results(result_id),
        actor_id TEXT NOT NULL REFERENCES staff(staff_id),
        facility_id TEXT NOT NULL REFERENCES facilities(facility_id),
        grant_id TEXT NOT NULL REFERENCES access_grants(grant_id),
        outcome TEXT NOT NULL CHECK(outcome IN ('REUSED_PRIOR_RESULT','REPEAT_CLINICALLY_NECESSARY','DEFERRED','REJECTED_PRIOR_RESULT')),
        reason TEXT NOT NULL,
        otherwise_planned INTEGER,
        repeat_order_performed INTEGER,
        standalone_collection_avoided INTEGER NOT NULL CHECK(standalone_collection_avoided IN (0,1)),
        decided_at INTEGER NOT NULL,
        active INTEGER NOT NULL CHECK(active IN (0,1)),
        previous_decision_id TEXT REFERENCES decisions(decision_id),
        evidence_json TEXT,
        impact_json TEXT NOT NULL
    );
    CREATE UNIQUE INDEX one_active_decision ON decisions(order_id) WHERE active=1;
    CREATE TABLE decision_changes (
        change_id TEXT PRIMARY KEY,
        decision_id TEXT NOT NULL UNIQUE REFERENCES decisions(decision_id),
        replacement_id TEXT REFERENCES decisions(decision_id),
        action TEXT NOT NULL CHECK(action IN ('CORRECTED','REVERSED')),
        reason TEXT NOT NULL,
        actor_id TEXT NOT NULL REFERENCES staff(staff_id),
        changed_at INTEGER NOT NULL
    );
    """,
    """
    ALTER TABLE patients ADD COLUMN face_photo_data TEXT;
    ALTER TABLE patients ADD COLUMN biometric_hash TEXT;
    ALTER TABLE patients ADD COLUMN biometric_finger TEXT;
    """,
    """
    ALTER TABLE encounters ADD COLUMN diagnosis TEXT;
    ALTER TABLE encounters ADD COLUMN clinical_notes TEXT;
    ALTER TABLE encounters ADD COLUMN prescriptions TEXT;
    ALTER TABLE diagnostic_results ADD COLUMN attachment_name TEXT;
    ALTER TABLE diagnostic_results ADD COLUMN attachment_mime TEXT;
    ALTER TABLE diagnostic_results ADD COLUMN attachment_data TEXT;
    """,
    """
    CREATE TABLE patient_sessions (
        token_hash TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL REFERENCES patients(patient_id),
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER
    );
    CREATE INDEX patient_session_expiry ON patient_sessions(expires_at);
    """,
    """
    ALTER TABLE access_grants ADD COLUMN is_emergency INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE access_grants ADD COLUMN emergency_reason TEXT;
    """,
]


class Database:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.path, timeout=5)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def migrate(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as connection:
            connection.execute("PRAGMA journal_mode=WAL")
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            if version > len(MIGRATIONS):
                raise RuntimeError("Database schema is newer than this application.")
            for index in range(version, len(MIGRATIONS)):
                connection.executescript(
                    f"BEGIN IMMEDIATE;\n{MIGRATIONS[index]}\nPRAGMA user_version={index + 1};\nCOMMIT;"
                )
