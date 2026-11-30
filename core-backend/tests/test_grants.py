import json
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from ilera_core.authorization import require_patient_access
from ilera_core.config import Settings
from ilera_core.db import Database
from ilera_core.main import create_app
from ilera_core.schemas import Staff
from ilera_core.seed import seed_demo

PASSWORD = "Synthetic-test-password-123!"


def login(client, email="clerk.b@ilera.demo"):
    response = client.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200
    return response.json()["staff"]


@pytest.fixture
def env(tmp_path):
    settings = Settings(database_path=tmp_path / "demo.sqlite3", login_limit=100, expose_staff_otp=True)
    database = Database(settings.database_path)
    seed_demo(database, PASSWORD)
    now = [1_800_000_000]
    with TestClient(create_app(settings, lambda: now[0])) as client:
        login(client, "clerk.a@ilera.demo")
        patients = []
        for name in ["First Synthetic", "Second Synthetic"]:
            response = client.post(
                "/patients",
                json={
                    "name": name,
                    "dob": "1990-01-01",
                    "sex": "Other",
                    "phone": "0800000" + str(len(patients)),
                    "address": "Demo address",
                },
            )
            assert response.status_code == 201
            patients.append(response.json()["patient_id"])
        login(client)
        yield client, database, settings, now, patients


def request_grant(client, patient_id, scope=None, purpose="Registration only"):
    response = client.post(
        "/access-requests",
        json={"patient_id": patient_id, "scope": scope or ["DEMOGRAPHICS"], "purpose": purpose},
    )
    assert response.status_code == 201, response.text
    result = response.json()
    assert result["expires_at"] is None
    assert result["approval_mode"] == "SIMULATED_OTP"
    assert len(result["simulated_otp"]) == 6
    return result


def approve(client, request, **extra):
    return client.post(
        f"/access-requests/{request['grant_id']}/approve",
        json={"otp_code": request["simulated_otp"], **extra},
    )


def test_approval_scopes_patient_boundary_and_revoke(env):
    client, _, _, _, patients = env
    pid, other = patients
    assert client.get(f"/patients/{pid}").status_code == 403
    grant = request_grant(client, pid)
    assert client.get(f"/patients/{pid}/active-grant").json() is None
    assert client.get(f"/patients/{pid}").status_code == 403
    response = approve(client, grant)
    assert response.status_code == 200
    approved = response.json()
    assert approved["status"] == "APPROVED"
    assert "simulated_otp" not in approved
    assert approved["actor_id"] == "stf_clerk_b"
    assert approved["facility_id"] == "fac_hospital_b"
    assert client.get(f"/patients/{pid}").status_code == 200
    assert client.get(f"/patients/{other}").status_code == 403
    assert client.get(f"/patients/{pid}/active-grant").json()["grant_id"] == grant["grant_id"]
    assert client.post(f"/grants/{grant['grant_id']}/revoke").json()["status"] == "REVOKED"
    assert client.post(f"/grants/{grant['grant_id']}/revoke").status_code == 200
    assert client.get(f"/patients/{pid}").status_code == 403
    assert client.get(f"/patients/{pid}/active-grant").json() is None
    assert approve(client, grant).status_code == 409


def test_expiry_at_boundary_and_restart(env):
    client, _, settings, now, patients = env
    pid = patients[0]
    grant = request_grant(client, pid)
    assert approve(client, grant, duration_minutes=1).status_code == 200
    with TestClient(create_app(settings, lambda: now[0])) as restarted:
        login(restarted)
        now[0] += 59
        assert restarted.get(f"/patients/{pid}").status_code == 200
        now[0] += 1
        assert restarted.get(f"/patients/{pid}").status_code == 403
        assert restarted.get(f"/patients/{pid}/active-grant").json() is None
        assert restarted.get(f"/access-requests/{grant['grant_id']}").json()["status"] == "EXPIRED"
        assert approve(restarted, grant).status_code == 409


def test_pending_expiry_and_denial(env):
    client, _, _, now, patients = env
    grant = request_grant(client, patients[0])
    now[0] += 300
    assert approve(client, grant).status_code == 409
    assert client.get(f"/access-requests/{grant['grant_id']}").json()["status"] == "EXPIRED"
    grant = request_grant(client, patients[0])
    assert client.post(f"/access-requests/{grant['grant_id']}/deny").json()["status"] == "DENIED"
    assert client.post(f"/access-requests/{grant['grant_id']}/deny").status_code == 200
    assert approve(client, grant).status_code == 409
    assert client.get(f"/patients/{patients[0]}").status_code == 403


def test_otp_required_and_lockout_persisted(env):
    client, database, settings, now, patients = env
    grant = request_grant(client, patients[0])
    url = f"/access-requests/{grant['grant_id']}/approve"
    assert client.post(url, json={"duration_minutes": 10}).status_code == 422
    wrong = "000000" if grant["simulated_otp"] != "000000" else "999999"
    for _ in range(4):
        assert client.post(url, json={"otp_code": wrong}).status_code == 403
    with TestClient(create_app(settings, lambda: now[0])) as restarted:
        login(restarted)
        assert restarted.post(url, json={"otp_code": wrong}).status_code == 403
        assert approve(restarted, grant).status_code == 409
        assert restarted.get(f"/access-requests/{grant['grant_id']}").json()["status"] == "DENIED"
    with database.connect() as connection:
        row = connection.execute("SELECT failed_attempts,simulated_otp FROM access_grants").fetchone()
        assert tuple(row) == (5, None)


@pytest.mark.parametrize("email", ["clerk.a@ilera.demo", "clinician.b@ilera.demo", "admin.b@ilera.demo"])
def test_request_not_transferable(env, email):
    client, _, _, _, patients = env
    grant = request_grant(client, patients[0])
    login(client, email)
    assert client.get(f"/access-requests/{grant['grant_id']}").status_code == 404
    assert approve(client, grant).status_code == 404
    assert client.post(f"/access-requests/{grant['grant_id']}/deny").status_code == 404
    assert client.post(f"/grants/{grant['grant_id']}/revoke").status_code == 404
    assert client.get(f"/patients/{patients[0]}/active-grant").json() is None


def test_no_clerk_clinical_scope_and_no_forged_actor(env):
    client, _, _, _, patients = env
    payload = {"patient_id": patients[0], "scope": ["DIAGNOSTIC_RESULTS"], "purpose": "Registration only"}
    assert client.post("/access-requests", json=payload).status_code == 403
    assert client.post("/access-requests", json=payload | {"actor_id": "stf_clinician_b"}).status_code == 422
    assert (
        client.post(
            "/access-requests", json=payload | {"scope": ["DEMOGRAPHICS"], "purpose": "Diagnostic review"}
        ).status_code
        == 403
    )
    login(client, "admin.b@ilera.demo")
    assert client.post("/access-requests", json=payload).status_code == 403


def test_clinical_only_scope_does_not_unlock_demographics(env):
    client, _, _, _, patients = env
    login(client, "clinician.b@ilera.demo")
    grant = request_grant(client, patients[0], ["DIAGNOSTIC_RESULTS"], "Diagnostic review")
    assert approve(client, grant).status_code == 200
    assert client.get(f"/patients/{patients[0]}").status_code == 403


def test_new_request_replaces_old_authorization(env):
    client, _, _, _, patients = env
    first = request_grant(client, patients[0])
    assert approve(client, first).status_code == 200
    second = request_grant(client, patients[0])
    assert client.get(f"/access-requests/{first['grant_id']}").json()["status"] == "REVOKED"
    assert client.get(f"/patients/{patients[0]}").status_code == 403
    assert client.post(f"/access-requests/{second['grant_id']}/deny").status_code == 200
    assert client.get(f"/patients/{patients[0]}/active-grant").json() is None


@pytest.mark.parametrize("duration", [0, 61, 1.5, "30"])
def test_duration_bounds(env, duration):
    client, _, _, _, patients = env
    grant = request_grant(client, patients[0])
    assert approve(client, grant, duration_minutes=duration).status_code == 422


def test_concurrent_approval_cannot_extend_grant(env):
    client, database, _, _, patients = env
    grant = request_grant(client, patients[0])
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: approve(client, grant), range(2)))
    assert sorted(r.status_code for r in responses) == [200, 409]
    with database.connect() as connection:
        assert (
            connection.execute(
                "SELECT count(*) FROM audit_events WHERE action='ACCESS_APPROVED_SIMULATED'"
            ).fetchone()[0]
            == 1
        )


def test_role_facility_changes_invalidate_bound_grant(env):
    client, database, _, _, patients = env
    grant = request_grant(client, patients[0])
    assert approve(client, grant).status_code == 200
    with database.connect() as connection:
        connection.execute("UPDATE staff SET role='CLINICIAN' WHERE staff_id='stf_clerk_b'")
    assert client.get(f"/patients/{patients[0]}").status_code == 403
    with database.connect() as connection:
        connection.execute(
            "UPDATE staff SET role='REGISTRATION_CLERK',facility_id='fac_hospital_a' WHERE staff_id='stf_clerk_b'"
        )
    assert client.get(f"/patients/{patients[0]}").status_code == 403


def test_reusable_guard_checks_role_and_purpose(env):
    client, database, _, now, patients = env
    staff = Staff.model_validate(login(client, "lab.a@ilera.demo"))
    grant = request_grant(client, patients[0], ["DIAGNOSTIC_RESULTS"], "Result entry")
    assert approve(client, grant).status_code == 200
    with database.connect() as connection:
        with pytest.raises(HTTPException):
            require_patient_access(
                connection, staff, patients[0], "DIAGNOSTIC_RESULTS", now[0], allowed_roles={"CLINICIAN"}
            )
        with pytest.raises(HTTPException):
            require_patient_access(
                connection,
                staff,
                patients[0],
                "DIAGNOSTIC_RESULTS",
                now[0],
                allowed_roles={"LAB_PERSONNEL"},
                purpose="Diagnostic review",
            )
        assert (
            require_patient_access(
                connection,
                staff,
                patients[0],
                "DIAGNOSTIC_RESULTS",
                now[0],
                allowed_roles={"LAB_PERSONNEL"},
                purpose="Result entry",
            )["grant_id"]
            == grant["grant_id"]
        )
        events = json.dumps([dict(row) for row in connection.execute("SELECT * FROM audit_events")])
        assert grant["simulated_otp"] not in events


def test_anonymous_and_existing_facility_reads_need_approval(env):
    client, _, _, _, patients = env
    login(client, "clerk.a@ilera.demo")
    assert client.get(f"/patients/{patients[0]}").status_code == 403
    grant = request_grant(client, patients[0])
    client.post("/auth/logout")
    assert approve(client, grant).status_code == 401
    assert client.get(f"/access-requests/{grant['grant_id']}").status_code == 401
    assert client.post(f"/access-requests/{grant['grant_id']}/deny").status_code == 401
