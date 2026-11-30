import sqlite3

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from ilera_core.config import Settings
from ilera_core.db import MIGRATIONS, Database
from ilera_core.main import COOKIE, create_app
from ilera_core.security import token_hash, verify_password
from ilera_core.seed import ACCOUNTS, seed_demo

PASSWORD = "Synthetic-test-password-123!"


@pytest.fixture
def setup(tmp_path):
    settings = Settings(database_path=tmp_path / "demo.sqlite3", login_limit=20, expose_staff_otp=True)
    database = Database(settings.database_path)
    seed_demo(database, PASSWORD)
    now = [1_800_000_000.0]
    return settings, database, now


def login(client, email="clinician.b@ilera.demo", password=PASSWORD):
    return client.post("/auth/login", json={"email": email, "password": password})


@pytest.mark.parametrize("account", ACCOUNTS)
def test_frontend_session_contract_and_cookie(setup, account):
    settings, database, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        response = login(client, account[3])
        assert response.status_code == 200
        staff = response.json()["staff"]
        assert set(staff) == {"staff_id", "name", "email", "role", "facility_id", "facility_name"}
        assert staff["staff_id"] == account[0]
        assert staff["role"] == account[4]
        assert "password" not in response.text
        assert "HttpOnly" in response.headers["set-cookie"]
        assert "SameSite=strict" in response.headers["set-cookie"]
        assert response.headers["cache-control"] == "no-store"
        assert client.get("/auth/me").json() == response.json()
        with database.connect() as connection:
            stored = connection.execute("SELECT token_hash FROM sessions").fetchone()[0]
        assert stored == token_hash(client.cookies[COOKIE])
        assert stored != client.cookies[COOKIE]


def test_expiry_restart_and_logout(setup):
    settings, database, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        assert login(client).status_code == 200
        token = client.cookies[COOKIE]
    with TestClient(create_app(settings, lambda: now[0])) as client:
        client.cookies.set(COOKIE, token)
        assert client.get("/auth/me").status_code == 200
        assert client.post("/auth/logout").json() == {"ok": True}
        client.cookies.set(COOKIE, token)
        assert client.get("/auth/me").status_code == 401
        assert login(client).status_code == 200
        now[0] += settings.session_seconds
        assert client.get("/auth/me").status_code == 401
    with database.connect() as connection:
        actions = [r[0] for r in connection.execute("SELECT action FROM audit_events")]
    assert actions == ["STAFF_LOGIN", "STAFF_LOGOUT", "STAFF_LOGIN"]


def test_invalid_credentials_validation_and_no_session(setup):
    settings, _, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        assert client.get("/auth/me").status_code == 401
        for email in ["clinician.b@ilera.demo", "missing@ilera.demo"]:
            response = login(client, email, "wrong")
            assert response.status_code == 401
            assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"
        response = client.post("/auth/login", json={"email": "a", "password": PASSWORD, "role": "CLINICIAN"})
        assert response.status_code == 422
        assert PASSWORD not in response.text
        assert client.post("/auth/logout").status_code == 200


@pytest.mark.parametrize(
    "change,status",
    [
        ("UPDATE facilities SET verification_status='UNVERIFIED'", 403),
        ("UPDATE staff SET active=0", 401),
    ],
)
def test_facility_and_staff_revocation_apply_to_existing_sessions(setup, change, status):
    settings, database, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        assert login(client).status_code == 200
        with database.connect() as connection:
            connection.execute(change)
        assert client.get("/auth/me").status_code == status
        assert login(client).status_code == status


def test_login_rotation_revokes_previous_session(setup):
    settings, _, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        login(client)
        previous = client.cookies[COOKIE]
        login(client)
        assert client.cookies[COOKIE] != previous
        with TestClient(create_app(settings, lambda: now[0])) as replay:
            replay.cookies.set(COOKIE, previous)
            assert replay.get("/auth/me").status_code == 401


def test_browser_origin_boundary_and_cors(setup):
    settings, _, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        for headers in [{"Origin": "https://evil.example"}, {"Sec-Fetch-Site": "cross-site"}]:
            response = client.post(
                "/auth/login", json={"email": "clerk.a@ilera.demo", "password": PASSWORD}, headers=headers
            )
            assert response.status_code == 403
        response = client.post(
            "/auth/login",
            json={"email": "clerk.a@ilera.demo", "password": PASSWORD},
            headers={"Origin": "http://localhost:3000"},
        )
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
        assert client.post("/auth/logout", headers={"Origin": "https://evil.example"}).status_code == 403
        assert client.get("/auth/me").status_code == 200


def test_rate_limit_persists_and_expires(setup):
    settings, _, now = setup
    settings.login_limit = 2
    for _ in range(2):
        with TestClient(create_app(settings, lambda: now[0])) as client:
            assert login(client, password="wrong").status_code == 401
    with TestClient(create_app(settings, lambda: now[0])) as client:
        assert login(client).status_code == 429
        now[0] += settings.login_window_seconds
        assert login(client).status_code == 200


def test_seed_is_non_destructive_and_passwords_hashed(setup):
    _, database, _ = setup
    seed_demo(database, "Another-long-demo-password")
    with database.connect() as connection:
        rows = connection.execute("SELECT password_hash FROM staff").fetchall()
        assert len(rows) == 5
        assert len({r[0] for r in rows}) == 5
        assert all(verify_password(PASSWORD, r[0]) for r in rows)
        assert connection.execute("PRAGMA user_version").fetchone()[0] == len(MIGRATIONS)
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute("UPDATE staff SET facility_id='missing'")


def test_health_empty_database_secure_cookie_and_synthetic_guard(tmp_path):
    settings = Settings(database_path=tmp_path / "fresh.sqlite3", cookie_secure=True)
    with TestClient(create_app(settings), base_url="https://testserver") as client:
        assert client.get("/health/live").json()["synthetic_only"] is True
        assert client.get("/health/ready").status_code == 200
        assert login(client).status_code == 401
        seed_demo(Database(settings.database_path), PASSWORD)
        assert "Secure" in login(client).headers["set-cookie"]
        assert client.get("/auth/me").status_code == 200
    with pytest.raises(ValidationError):
        Settings(synthetic_only=False)
