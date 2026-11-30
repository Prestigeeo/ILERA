import re
import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from ilera_core.config import Settings
from ilera_core.db import MIGRATIONS, Database
from ilera_core.main import create_app
from ilera_core.seed import seed_demo

PASSWORD = "Synthetic-test-password-123!"
PATIENT = {
    "name": "Ada Demo (Synthetic)",
    "dob": "1990-04-14",
    "sex": "Female",
    "phone": "0800-000-0101",
    "address": "1 Demo Street",
    "next_of_kin": "Demo Kin",
}


def login(client, email="clerk.a@ilera.demo"):
    assert client.post("/auth/login", json={"email": email, "password": PASSWORD}).status_code == 200


@pytest.fixture
def env(tmp_path):
    settings = Settings(database_path=tmp_path / "demo.sqlite3", login_limit=100, expose_staff_otp=True)
    database = Database(settings.database_path)
    seed_demo(database, PASSWORD)
    app = create_app(settings, lambda: 1_800_000_000)
    with TestClient(app) as client:
        login(client)
        yield client, database, settings


def enroll(client, **changes):
    response = client.post("/patients", json=PATIENT | changes)
    assert response.status_code == 201, response.text
    return response.json()


def issue(client, patient_id):
    response = client.post("/cards", json={"patient_id": patient_id})
    assert response.status_code == 200, response.text
    return response.json()


def test_lifecycle_and_restart(env):
    client, database, settings = env
    patient = enroll(client)
    pid = patient["patient_id"]
    assert re.fullmatch(r"ILR-[A-Z0-9]{4}-[A-Z0-9]{4}", pid)
    assert patient["card_ref"] == ""
    first = issue(client, pid)
    assert first["qr_payload"] == first["card_ref"]
    assert pid not in first["qr_payload"]
    assert PATIENT["name"] not in first["qr_payload"]
    assert issue(client, pid) == first
    assert client.post(f"/cards/{first['card_ref']}/reissue").status_code == 409
    assert (
        client.post(f"/cards/{first['card_ref']}/revoke", json={"reason": "Reported lost"}).status_code == 200
    )
    assert client.get("/patients/resolve", params={"card_ref": first["card_ref"]}).status_code == 403
    assert client.post("/cards", json={"patient_id": pid}).status_code == 409
    replacement = client.post(f"/cards/{first['card_ref']}/reissue").json()
    assert replacement["patient_id"] == pid
    assert replacement["card_ref"] != first["card_ref"]
    assert replacement["card_status"] == "REISSUED"
    assert client.post(f"/cards/{first['card_ref']}/reissue").json() == replacement
    assert len(replacement["card_history"]) == 2
    assert client.get("/patients/resolve", params={"card_ref": first["card_ref"]}).status_code == 403
    assert client.get("/patients/resolve", params={"card_ref": replacement["card_ref"]}).status_code == 200
    with TestClient(create_app(settings, lambda: 1_800_000_000)) as restarted:
        login(restarted)
        grant = restarted.post(
            "/access-requests",
            json={"patient_id": pid, "scope": ["DEMOGRAPHICS"], "purpose": "Registration only"},
        ).json()
        assert (
            restarted.post(
                f"/access-requests/{grant['grant_id']}/approve", json={"otp_code": grant["simulated_otp"]}
            ).status_code
            == 200
        )
        restored = restarted.get(f"/patients/{pid}").json()
        assert restored["name"] == patient["name"]
        assert restored["card_history"] == replacement["card_history"]
    with database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM patients").fetchone()[0] == 1
        actions = [r[0] for r in connection.execute("SELECT action FROM audit_events")]
        assert actions.count("CARD_ISSUED") == 1
        assert actions.count("CARD_REISSUED") == 1
        assert actions.count("CARD_REVOKED") == 1


def test_cross_facility_lookup_is_minimal_and_not_authorization(env):
    client, _, _ = env
    patient = enroll(client)
    card = issue(client, patient["patient_id"])
    login(client, "clerk.b@ilera.demo")
    for params in [{"card_ref": card["card_ref"]}, {"health_id": patient["patient_id"]}]:
        response = client.get("/patients/resolve", params=params)
        assert response.status_code == 200
        assert set(response.json()) == {
            "patient_id",
            "name",
            "age_band",
            "card_ref",
            "card_status",
            "issuer_facility",
            "issued_at",
        }
        assert response.headers["Cache-Control"] == "no-store"
    assert client.get(f"/patients/{patient['patient_id']}").status_code == 403
    assert client.post("/cards", json={"patient_id": patient["patient_id"]}).status_code == 403
    assert (
        client.post(f"/cards/{card['card_ref']}/revoke", json={"reason": "Reported lost"}).status_code == 403
    )
    assert client.post(f"/cards/{card['card_ref']}/reissue").status_code == 403


@pytest.mark.parametrize("email", ["clinician.b@ilera.demo", "lab.a@ilera.demo"])
def test_role_restrictions(env, email):
    client, _, _ = env
    patient = enroll(client)
    card = issue(client, patient["patient_id"])
    login(client, email)
    assert client.post("/patients", json=PATIENT).status_code == 403
    assert client.post("/cards", json={"patient_id": patient["patient_id"]}).status_code == 403
    assert (
        client.post(f"/cards/{card['card_ref']}/revoke", json={"reason": "Reported lost"}).status_code == 403
    )
    assert client.get(f"/patients/{patient['patient_id']}").status_code == 403
    expected = 200 if email.startswith("clinician") else 403
    assert client.get("/patients/resolve", params={"card_ref": card["card_ref"]}).status_code == expected


def test_duplicate_normalization_review_and_audit(env):
    client, database, _ = env
    first = enroll(client)
    for changes in [{"name": "  ADA   DEMO (synthetic) "}, {"name": "Changed name", "phone": "08000000101"}]:
        response = client.post("/patients", json=PATIENT | changes)
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "DUPLICATE_PATIENT"
        assert response.json()["duplicates"][0]["patient_id"] == first["patient_id"]
        assert "address" not in response.json()["duplicates"][0]
    assert client.post("/patients", json=PATIENT | {"override_duplicate": True}).status_code == 422
    second = enroll(
        client, override_duplicate=True, duplicate_override_reason="Reviewed: different synthetic person"
    )
    assert first["patient_id"] != second["patient_id"]
    with database.connect() as connection:
        row = connection.execute(
            "SELECT duplicate_override_reason FROM patients WHERE patient_id=?", (second["patient_id"],)
        ).fetchone()
        assert row[0] == "Reviewed: different synthetic person"
        assert (
            connection.execute(
                "SELECT count(*) FROM audit_events WHERE action='DUPLICATE_REVIEW_OVERRIDE'"
            ).fetchone()[0]
            == 1
        )


@pytest.mark.parametrize(
    "changes",
    [
        {"dob": "2099-01-01"},
        {"dob": "invalid"},
        {"name": "  "},
        {"phone": "no digits"},
        {"facility_id": "forged"},
        {"patient_id": "forged"},
    ],
)
def test_invalid_enrollment_has_no_side_effects(env, changes):
    client, database, _ = env
    assert client.post("/patients", json=PATIENT | changes).status_code == 422
    with database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM patients").fetchone()[0] == 0


def test_lookup_errors_and_unauthenticated_access(env):
    client, _, _ = env
    assert client.get("/patients/resolve").status_code == 422
    assert client.get("/patients/resolve", params={"card_ref": "x", "health_id": "y"}).status_code == 422
    assert client.get("/patients/resolve", params={"card_ref": "missing"}).status_code == 404
    assert client.post("/cards", json={"patient_id": "missing"}).status_code == 404
    client.post("/auth/logout")
    assert client.post("/patients", json=PATIENT).status_code == 401
    assert client.get("/patients/resolve", params={"health_id": "missing"}).status_code == 401
    assert client.post("/cards", json={"patient_id": "missing"}).status_code == 401


def test_old_retries_cannot_revive_cards(env):
    client, _, _ = env
    pid = enroll(client)["patient_id"]
    old = issue(client, pid)["card_ref"]
    for _ in range(2):
        assert client.post(f"/cards/{old}/revoke", json={"reason": "Reported lost"}).status_code == 200
    new = client.post(f"/cards/{old}/reissue").json()["card_ref"]
    assert client.post(f"/cards/{old}/revoke", json={"reason": "Stale request"}).status_code == 409
    client.post(f"/cards/{new}/revoke", json={"reason": "Replacement lost"})
    assert client.post(f"/cards/{old}/reissue").status_code == 409
    assert client.post(f"/cards/{new}/reissue").status_code == 200


def test_concurrent_issue_and_enrollment(env):
    client, database, _ = env
    # TestClient calls execute on separate worker threads; SQLite serializes write transactions.
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.post("/patients", json=PATIENT), range(2)))
    assert sorted(r.status_code for r in responses) == [201, 409]
    pid = next(r.json()["patient_id"] for r in responses if r.status_code == 201)
    with ThreadPoolExecutor(max_workers=2) as pool:
        cards = list(pool.map(lambda _: issue(client, pid), range(2)))
    assert cards[0]["card_ref"] == cards[1]["card_ref"]
    old = cards[0]["card_ref"]
    client.post(f"/cards/{old}/revoke", json={"reason": "Reported lost"})
    with ThreadPoolExecutor(max_workers=2) as pool:
        replacements = list(pool.map(lambda _: client.post(f"/cards/{old}/reissue"), range(2)))
    assert all(response.status_code == 200 for response in replacements)
    assert replacements[0].json()["card_ref"] == replacements[1].json()["card_ref"]
    with database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM cards").fetchone()[0] == 2
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO cards (card_ref,patient_id,status,issued_at,issuer_facility_id,issued_by) "
                "VALUES ('second',?,'ACTIVE',0,'fac_hospital_a','stf_clerk_a')",
                (pid,),
            )


def test_upgrade_v1_preserves_staff(tmp_path):
    database = Database(tmp_path / "v1.sqlite3")
    with database.connect() as connection:
        connection.executescript(MIGRATIONS[0] + "PRAGMA user_version=1;")
        connection.execute("INSERT INTO facilities VALUES ('legacy','Legacy synthetic facility','VERIFIED')")
    database.migrate()
    database.migrate()
    with database.connect() as connection:
        assert (
            connection.execute("SELECT name FROM facilities WHERE facility_id='legacy'").fetchone()[0]
            == "Legacy synthetic facility"
        )
        assert connection.execute("PRAGMA user_version").fetchone()[0] == len(MIGRATIONS)
        assert connection.execute("SELECT count(*) FROM patients").fetchone()[0] == 0
