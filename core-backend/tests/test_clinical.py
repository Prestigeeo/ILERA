import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from ilera_core.config import Settings
from ilera_core.db import Database
from ilera_core.main import create_app
from ilera_core.seed import seed_demo

PASSWORD = "Synthetic-test-password-123!"
ENCOUNTER = {
    "visit_type": "Outpatient",
    "department": "General Medicine",
    "presenting_complaint": "Synthetic test visit",
    "registration_duration_seconds": 31,
    "registration_mode": "card_assisted",
}
RESULT = {
    "test_code": "58410-2",
    "display_name": "Complete Blood Count",
    "date": "2026-11-01",
    "value": "13.4",
    "unit": "g/dL",
    "specimen": "whole blood",
    "report": "Synthetic report only",
    "attested": True,
}


def login(client, email):
    response = client.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200


def grant(client, pid, role, scope=None):
    purpose = {"clerk": "Registration only", "lab": "Result entry", "clinician": "Diagnostic review"}[role]
    scope = scope or (["DEMOGRAPHICS"] if role == "clerk" else ["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"])
    response = client.post("/access-requests", json={"patient_id": pid, "scope": scope, "purpose": purpose})
    assert response.status_code == 201
    g = response.json()
    assert (
        client.post(
            f"/access-requests/{g['grant_id']}/approve", json={"otp_code": g["simulated_otp"]}
        ).status_code
        == 200
    )
    return g["grant_id"]


@pytest.fixture
def env(tmp_path):
    settings = Settings(database_path=tmp_path / "demo.sqlite3", login_limit=100, expose_staff_otp=True)
    database = Database(settings.database_path)
    seed_demo(database, PASSWORD)
    now = [1_800_000_000]
    with TestClient(create_app(settings, lambda: now[0])) as client:
        login(client, "clerk.a@ilera.demo")
        patients = []
        encounters = []
        for index in range(2):
            p = client.post(
                "/patients",
                json={
                    "name": f"Synthetic Person {index}",
                    "dob": "1990-01-01",
                    "sex": "Other",
                    "phone": f"0800000{index}",
                    "address": "Demo street",
                },
            ).json()
            pid = p["patient_id"]
            patients.append(pid)
            grant(client, pid, "clerk")
            response = client.post("/encounters", json={"patient_id": pid, **ENCOUNTER})
            assert response.status_code == 201, response.text
            encounters.append(response.json()["encounter_id"])
        login(client, "lab.a@ilera.demo")
        gid = grant(client, patients[0], "lab")
        payload = {"patient_id": patients[0], "encounter_id": encounters[0], **RESULT}
        yield client, database, settings, now, patients, encounters, gid, payload


def save(client, payload, key=None):
    response = client.post("/results", json=payload, headers={"Idempotency-Key": key} if key else {})
    assert response.status_code == 201, response.text
    return response.json()


def test_two_facility_history_and_provenance_persist(env):
    client, database, settings, now, patients, encounters, _, payload = env
    result = save(client, payload)
    assert result["source_facility_id"] == "fac_hospital_a"
    assert result["recorded_by"] == "stf_lab_a"
    assert result["encounter_id"] == encounters[0]
    assert result["verification_method"] == "STAFF_ATTESTATION_SYNTHETIC"
    assert result["verification_status"] == "VERIFIED"
    login(client, "clinician.b@ilera.demo")
    assert client.get(f"/patients/{patients[0]}/summary").status_code == 403
    grant(client, patients[0], "clinician")
    summary = client.get(f"/patients/{patients[0]}/summary")
    assert summary.status_code == 200
    assert summary.json()["results"] == [result]
    assert summary.json()["demographics"]["name"] == "Synthetic Person 0"
    assert client.get(f"/results/{result['result_id']}").json() == result
    assert client.get(f"/patients/{patients[1]}/summary").status_code == 403
    # Facility display name changes must not rewrite recorded result provenance.
    with database.connect() as connection:
        connection.execute(
            "UPDATE facilities SET name='Renamed synthetic facility' WHERE facility_id='fac_hospital_a'"
        )
    with TestClient(create_app(settings, lambda: now[0])) as restarted:
        login(restarted, "clinician.b@ilera.demo")
        assert restarted.get(f"/results/{result['result_id']}").json() == result


@pytest.mark.parametrize(
    "email,role",
    [("clerk.a@ilera.demo", "clerk"), ("clerk.b@ilera.demo", "clerk"), ("lab.a@ilera.demo", "lab")],
)
def test_non_clinicians_never_receive_history(env, email, role):
    client, _, _, _, patients, _, _, payload = env
    saved = save(client, payload)
    login(client, email)
    grant(client, patients[0], role)
    response = client.get(f"/patients/{patients[0]}/summary")
    assert response.status_code == 200
    assert response.json()["results"] == []
    assert "demographics" in response.json()
    assert saved["result_id"] not in response.text
    assert RESULT["report"] not in response.text
    assert client.get(f"/results/{saved['result_id']}").status_code == 403


def test_scope_filtering_and_unverified_label(env):
    client, _, _, _, patients, _, _, payload = env
    saved = save(client, payload | {"attested": False})
    assert saved["verification_status"] == "UNVERIFIED"
    assert saved["verification_method"] == "UNVERIFIED"
    login(client, "clinician.b@ilera.demo")
    grant(client, patients[0], "clinician", ["DEMOGRAPHICS"])
    assert client.get(f"/patients/{patients[0]}/summary").json()["results"] == []
    assert client.get(f"/results/{saved['result_id']}").status_code == 403
    grant(client, patients[0], "clinician", ["DIAGNOSTIC_RESULTS"])
    response = client.get(f"/patients/{patients[0]}/summary").json()
    assert "demographics" not in response
    assert response["results"][0]["verification_status"] == "UNVERIFIED"


def test_wrong_patient_and_foreign_facility_encounters_rejected(env):
    client, _, _, _, patients, encounters, _, payload = env
    assert client.post("/results", json=payload | {"encounter_id": encounters[1]}).status_code == 404
    login(client, "clerk.b@ilera.demo")
    grant(client, patients[0], "clerk")
    foreign = client.post("/encounters", json={"patient_id": patients[0], **ENCOUNTER}).json()
    login(client, "lab.a@ilera.demo")
    assert (
        client.post("/results", json=payload | {"encounter_id": foreign["encounter_id"]}).status_code == 404
    )
    assert client.post("/results", json=payload | {"encounter_id": "missing"}).status_code == 404
    assert client.post("/results", json=payload | {"patient_id": patients[1]}).status_code == 403


@pytest.mark.parametrize(
    "changes",
    [
        {"date": "2099-01-01"},
        {"date": "not-a-date"},
        {"value": " "},
        {"attested": "true"},
        {"source": "Fake facility"},
        {"verification_status": "VERIFIED"},
        {"recorded_by": "forged"},
    ],
)
def test_invalid_or_forged_results_rejected(env, changes):
    client, database, _, _, _, _, _, payload = env
    response = client.post("/results", json=payload | changes)
    assert response.status_code == 422
    assert RESULT["report"] not in response.text
    with database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM diagnostic_results").fetchone()[0] == 0


def test_missing_encounter_and_role_write_boundaries(env):
    client, _, _, _, patients, _, _, payload = env
    missing = dict(payload)
    missing.pop("encounter_id")
    assert client.post("/results", json=missing).status_code == 422
    assert client.post("/encounters", json={"patient_id": patients[0], **ENCOUNTER}).status_code == 403
    for email, role in [("clerk.a@ilera.demo", "clerk"), ("clinician.b@ilera.demo", "clinician")]:
        login(client, email)
        grant(client, patients[0], role)
        assert client.post("/results", json=payload).status_code == 403
    login(client, "admin.b@ilera.demo")
    assert client.post("/results", json=payload).status_code == 403
    assert client.get(f"/patients/{patients[0]}/summary").status_code == 403


def test_revocation_and_expiry_block_read_write_and_replay(env):
    client, _, _, now, patients, _, gid, payload = env
    saved = save(client, payload, "result-retry")
    client.post(f"/grants/{gid}/revoke")
    assert (
        client.post("/results", json=payload, headers={"Idempotency-Key": "result-retry"}).status_code == 403
    )
    login(client, "clinician.b@ilera.demo")
    grant(client, patients[0], "clinician")
    now[0] += 1800
    assert client.get(f"/patients/{patients[0]}/summary").status_code == 403
    assert client.get(f"/results/{saved['result_id']}").status_code == 403
    assert client.post("/encounters", json={"patient_id": patients[0], **ENCOUNTER}).status_code == 403


def test_persistent_idempotency_conflict_and_concurrency(env):
    client, database, settings, now, _, _, _, payload = env
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: save(client, payload, "same-write"), range(2)))
    assert results[0] == results[1]
    assert (
        client.post(
            "/results", json=payload | {"value": "14.0"}, headers={"Idempotency-Key": "same-write"}
        ).status_code
        == 409
    )
    with TestClient(create_app(settings, lambda: now[0])) as restarted:
        login(restarted, "lab.a@ilera.demo")
        assert save(restarted, payload, "same-write") == results[0]
    with database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM diagnostic_results").fetchone()[0] == 1
        events = [dict(r) for r in connection.execute("SELECT * FROM audit_events")]
        assert sum(e["action"] == "DIAGNOSTIC_RESULT_RECORDED" for e in events) == 1
        assert RESULT["report"] not in json.dumps(events)
        assert RESULT["value"] not in json.dumps(events)


def test_encounter_idempotency_timing_and_foreign_key(env):
    client, database, _, _, patients, encounters, _, payload = env
    login(client, "clerk.b@ilera.demo")
    grant(client, patients[0], "clerk")
    body = {"patient_id": patients[0], **ENCOUNTER}
    headers = {"Idempotency-Key": "visit-retry"}
    first = client.post("/encounters", json=body, headers=headers)
    assert first.status_code == 201
    assert first.json()["facility_id"] == "fac_hospital_b"
    assert first.json()["registration_duration_seconds"] == 31
    assert client.post("/encounters", json=body, headers=headers).json() == first.json()
    assert (
        client.post("/encounters", json=body | {"department": "Changed"}, headers=headers).status_code == 409
    )
    for change in [
        {"registration_duration_seconds": -1},
        {"registration_mode": None},
        {"facility_id": "forged"},
    ]:
        assert client.post("/encounters", json=body | change).status_code == 422
    login(client, "lab.a@ilera.demo")
    saved = save(client, payload)
    with database.connect() as connection:
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "UPDATE diagnostic_results SET encounter_id=? WHERE result_id=?",
                (encounters[1], saved["result_id"]),
            )


def test_revoked_clinician_and_anonymous_access(env):
    client, _, _, _, patients, _, _, payload = env
    saved = save(client, payload)
    login(client, "clinician.b@ilera.demo")
    gid = grant(client, patients[0], "clinician")
    assert client.get(f"/results/{saved['result_id']}").status_code == 200
    client.post(f"/grants/{gid}/revoke")
    assert client.get(f"/results/{saved['result_id']}").status_code == 403
    assert client.get(f"/patients/{patients[0]}/summary").status_code == 403
    client.post("/auth/logout")
    assert client.get(f"/results/{saved['result_id']}").status_code == 401
    assert client.get(f"/patients/{patients[0]}/summary").status_code == 401
    assert client.post("/results", json=payload).status_code == 401


def test_lab_without_demographics_cannot_read_summary(env):
    client, _, _, _, patients, _, _, payload = env
    grant(client, patients[0], "lab", ["DIAGNOSTIC_RESULTS"])
    assert save(client, payload)["patient_id"] == patients[0]
    assert client.get(f"/patients/{patients[0]}/summary").status_code == 403
