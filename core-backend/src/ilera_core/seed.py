"""Explicit, non-destructive provisioning of the five synthetic frontend accounts."""

import os

from ilera_core.config import Settings
from ilera_core.db import Database
from ilera_core.security import hash_password

ACCOUNTS = [
    ("stf_clerk_a", "fac_hospital_a", "Bola Adesina (Synthetic)", "clerk.a@ilera.demo", "REGISTRATION_CLERK"),
    ("stf_lab_a", "fac_hospital_a", "Kemi Balogun (Synthetic)", "lab.a@ilera.demo", "LAB_PERSONNEL"),
    (
        "stf_clerk_b",
        "fac_hospital_b",
        "Seyi Ogunleye (Synthetic)",
        "clerk.b@ilera.demo",
        "REGISTRATION_CLERK",
    ),
    ("stf_clinician_b", "fac_hospital_b", "Dr. Ngozi Eze (Synthetic)", "clinician.b@ilera.demo", "CLINICIAN"),
    ("stf_admin_b", "fac_hospital_b", "Damilola Lawal (Synthetic)", "admin.b@ilera.demo", "FACILITY_ADMIN"),
]


def seed_demo(database: Database, password: str) -> None:
    if not 12 <= len(password) <= 256:
        raise ValueError("Demo password must contain between 12 and 256 characters.")
    database.migrate()
    with database.connect() as connection:
        connection.executemany(
            "INSERT OR IGNORE INTO facilities VALUES (?, ?, 'VERIFIED')",
            [
                ("fac_hospital_a", "Hospital A — Ikeja Community Health Center (Synthetic)"),
                ("fac_hospital_b", "Hospital B — Lagos Island General Annex (Synthetic)"),
            ],
        )
        for staff in ACCOUNTS:
            connection.execute(
                "INSERT OR IGNORE INTO staff "
                "(staff_id,facility_id,name,email,role,password_hash) VALUES (?,?,?,?,?,?)",
                (*staff, hash_password(password)),
            )


if __name__ == "__main__":
    password = os.environ.get("ILERA_CORE_DEMO_PASSWORD", "")
    seed_demo(Database(Settings().database_path), password)
    print("Synthetic facilities and staff provisioned; existing accounts preserved.")
