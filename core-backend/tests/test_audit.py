from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from test_auth import login
from test_auth import setup as setup  # noqa: F401
from test_identity import PATIENT
from test_orders import env as env  # noqa: F401

from ilera_core.main import create_app


def test_facility_isolation_masking_and_restart(setup):
    settings, database, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        assert client.get("/audit").status_code == 401
        login(client, "clerk.a@ilera.demo")
        foreign_id = client.post("/patients", json=PATIENT).json()["patient_id"]
        login(client, "admin.b@ilera.demo")
        # Facility admin cannot enroll patients (strict admin/patient isolation)
        assert client.post("/patients", json=PATIENT).status_code == 403
        login(client, "clerk.b@ilera.demo")
        patient_id = client.post(
            "/patients",
            json=PATIENT
            | {
                "name": "Another synthetic patient",
                "phone": "08000000999",
            },
        ).json()["patient_id"]
        login(client, "admin.b@ilera.demo")
        response = client.get("/audit")
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        events = response.json()["events"]
        assert any(e["target_patient_masked"] == "ILR-****" + patient_id[-4:] for e in events)
        assert all(e["actor_id"] in {"stf_clerk_b", "stf_admin_b"} for e in events)
        for sensitive in (
            patient_id,
            foreign_id,
            PATIENT["name"],
            PATIENT["phone"],
            "Another synthetic patient",
        ):
            assert sensitive not in response.text
        assert all(
            set(e)
            == {
                "event_id",
                "timestamp",
                "actor_id",
                "actor_name",
                "actor_role",
                "facility_name",
                "action",
                "target_patient_masked",
            }
            for e in events
        )
    with TestClient(create_app(settings, lambda: now[0])) as client:
        login(client, "admin.b@ilera.demo")
        assert client.get("/audit", params={"action": "PATIENT_ENROLLED"}).json()["events"] == [
            e for e in events if e["action"] == "PATIENT_ENROLLED"
        ]


@pytest.mark.parametrize(
    "email", ["clerk.a@ilera.demo", "clerk.b@ilera.demo", "lab.a@ilera.demo", "clinician.b@ilera.demo"]
)
def test_roles_denied(setup, email):
    settings, _, now = setup
    with TestClient(create_app(settings, lambda: now[0])) as client:
        login(client, email)
        assert client.get("/audit").status_code == 403


def test_pagination_filters_and_validation(setup):
    settings, database, now = setup
    with database.connect() as connection:
        connection.executemany(
            "INSERT INTO audit_events VALUES (?, ?, ?, ?, ?, ?)",
            [
                (
                    f"{i:032x}",
                    "stf_clinician_b",
                    "fac_hospital_b",
                    "CLINICIAN_DECISION_RECORDED",
                    int(now[0]),
                    None,
                )
                for i in range(7)
            ],
        )
    with TestClient(create_app(settings, lambda: now[0])) as client:
        login(client, "admin.b@ilera.demo")
        params = {"action": "DECISION_", "limit": 2}
        seen = []
        while True:
            data = client.get("/audit", params=params).json()
            seen.extend(e["event_id"] for e in data["events"])
            if not data["next_cursor"]:
                break
            params["cursor"] = data["next_cursor"]
        assert seen == [f"{i:032x}" for i in reversed(range(7))]
        day = datetime.fromtimestamp(now[0], UTC).date().isoformat()
        assert (
            len(client.get("/audit", params={"action": "DECISION_", "from": day, "to": day}).json()["events"])
            == 7
        )
        assert client.get("/audit", params={"actor": "%' OR 1=1 --"}).json()["events"] == []
        for invalid in (
            {"limit": 201},
            {"cursor": "bad"},
            {"from": "bad"},
            {"from": "2026-12-01", "to": "2026-01-01"},
        ):
            assert client.get("/audit", params=invalid).status_code == 422
        now[0] += settings.session_seconds
        assert client.get("/audit").status_code == 401


def test_related_entities_masked_and_filter_aliases(env):
    client, _, _, _, _, patients, _, _, _, _, _ = env
    login(client, "admin.b@ilera.demo")
    data = client.get("/audit").json()
    expected = "ILR-****" + patients[0][-4:]
    for action in ("ACCESS_APPROVED_SIMULATED", "ENCOUNTER_CREATED", "TEST_ORDER_PROPOSED"):
        events = [e for e in data["events"] if e["action"] == action]
        assert events and all(e["target_patient_masked"] == expected for e in events)
    events = client.get("/audit", params={"action": "ACCESS_APPROVED"}).json()["events"]
    assert len(events) == 1 and events[0]["action"] == "ACCESS_APPROVED_SIMULATED"
    assert "13.4" not in str(data)
    assert all(pid not in str(data) for pid in patients)
