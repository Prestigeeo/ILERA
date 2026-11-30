import json
import time

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from ilera_core.config import Settings
from ilera_core.db import Database
from ilera_core.main import create_app
from ilera_core.seed import seed_demo

PASSWORD = "Synthetic-test-password-123!"
SECRET = "synthetic-integration-shared-secret-123456789"


def login(client, email):
    assert client.post("/auth/login", json={"email": email, "password": PASSWORD}).status_code == 200


def grant(client, pid, role):
    request = client.post(
        "/access-requests",
        json={
            "patient_id": pid,
            "scope": ["DEMOGRAPHICS"] if role == "clerk" else ["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"],
            "purpose": {
                "clerk": "Registration only",
                "lab": "Result entry",
                "clinician": "Diagnostic review",
            }[role],
        },
    ).json()
    response = client.post(
        f"/access-requests/{request['grant_id']}/approve", json={"otp_code": request["simulated_otp"]}
    )
    assert response.status_code == 200, response.text
    return response.json()


def encounter(client, pid):
    response = client.post(
        "/encounters",
        json={
            "patient_id": pid,
            "visit_type": "Outpatient",
            "department": "General Medicine",
            "presenting_complaint": "Synthetic visit",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["encounter_id"]


def upstream_response(request):
    body = json.loads(request.content)
    record = body["authorized_records"][0]
    return {
        "request_id": body["request_id"],
        "patient_ref": body["patient_ref"],
        "encounter_ref": body["encounter_ref"],
        "status": "REVIEW_REQUIRED",
        "clinical_review_required": True,
        "explanation": "Clinician review required.",
        "candidates": [
            {
                "record_id": record["record_id"],
                "normalized_test_name": "Complete Blood Count",
                "matching_method": "approved_concept_match",
                "matching_score": 0.96,
                "reasons": ["Equivalent concept"],
                "limitations": ["Synthetic review only"],
                "evidence_refs": [record["record_id"]],
                "result_value": "FORGED upstream value",
                "verification_status": "verified",
            }
        ],
    }


@pytest.fixture
def env(tmp_path):
    settings = Settings(
        database_path=tmp_path / "demo.sqlite3",
        login_limit=100,
        expose_staff_otp=True,
        intelligence_jwt_secret=SECRET,
    )
    database = Database(settings.database_path)
    seed_demo(database, PASSWORD)
    state = {"calls": [], "handler": lambda request: httpx.Response(200, json=upstream_response(request))}

    def dispatch(request):
        state["calls"].append(request)
        return state["handler"](request)

    now = [int(time.time())]
    with TestClient(create_app(settings, lambda: now[0], httpx.MockTransport(dispatch))) as client:
        login(client, "clerk.a@ilera.demo")
        patients, encounters, results = [], [], []
        for i in range(2):
            login(client, "clerk.a@ilera.demo")
            patient = client.post(
                "/patients",
                json={
                    "name": f"Synthetic person {i}",
                    "dob": "1990-01-01",
                    "sex": "Other",
                    "phone": f"0800000{i}",
                    "address": "Demo street",
                },
            ).json()
            pid = patient["patient_id"]
            patients.append(pid)
            grant(client, pid, "clerk")
            enc = encounter(client, pid)
            encounters.append(enc)
            login(client, "lab.a@ilera.demo")
            grant(client, pid, "lab")
            response = client.post(
                "/results",
                json={
                    "patient_id": pid,
                    "encounter_id": enc,
                    "test_code": "58410-2",
                    "display_name": "CBC",
                    "date": "2026-01-01",
                    "value": "13.4",
                    "unit": "g/dL",
                    "specimen": "whole blood",
                    "attested": False,
                },
            )
            assert response.status_code == 201
            results.append(response.json())
        login(client, "clinician.b@ilera.demo")
        g = grant(client, patients[0], "clinician")
        enc_b = encounter(client, patients[0])
        order_input = {
            "patient_id": patients[0],
            "encounter_id": enc_b,
            "test_code": "58410-2",
            "test_name": "Full Blood Count",
            "specimen": "whole blood",
            "indication": "Synthetic review",
        }
        order = client.post("/orders", json=order_input, headers={"Idempotency-Key": "order-1"})
        assert order.status_code == 201, order.text
        match_input = {"order_id": order.json()["order_id"], "patient_id": patients[0]}
        yield (
            client,
            database,
            settings,
            now,
            state,
            patients,
            encounters,
            results,
            g,
            order_input,
            match_input,
        )


def test_bridge_scoped_token_records_and_authoritative_values(env):
    client, _, _, now, state, patients, _, results, g, _, match_input = env
    response = client.post("/intelligence/match", json=match_input)
    assert response.status_code == 200
    candidate = response.json()["candidates"][0]
    assert candidate["result_id"] == results[0]["result_id"]
    assert candidate["value"] == "13.4"
    assert candidate["verification_status"] == "UNVERIFIED"
    assert candidate["review_required"] is True
    assert results[1]["result_id"] not in response.text
    request = state["calls"][0]
    token = request.headers["authorization"].split()[1]
    claims = jwt.decode(
        token, SECRET, algorithms=["HS256"], audience="ilera-intelligence", issuer="ilera-core-backend"
    )
    assert claims["patient_ref"] == patients[0]
    assert claims["grant_id"] == g["grant_id"]
    assert claims["role"] == "clinician"
    assert claims["scope"] == ["intelligence:match"]
    assert claims["exp"] == now[0] + 60
    body = json.loads(request.content)
    assert len(body["authorized_records"]) == 1
    assert body["requested_test"]["name"] == "Full Blood Count"
    assert "phone" not in request.content.decode()
    assert "report" not in body["authorized_records"][0]


def test_order_retry_and_wrong_encounter(env):
    client, database, _, _, _, patients, encounters, _, _, order_input, match_input = env
    replay = client.post("/orders", json=order_input, headers={"Idempotency-Key": "order-1"})
    assert replay.status_code == 201
    assert replay.json()["order_id"] == match_input["order_id"]
    assert (
        client.post(
            "/orders", json=order_input | {"test_name": "Changed"}, headers={"Idempotency-Key": "order-1"}
        ).status_code
        == 409
    )
    assert client.post("/orders", json=order_input | {"encounter_id": encounters[0]}).status_code == 404
    assert client.post("/orders", json=order_input | {"patient_id": patients[1]}).status_code == 403
    with database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM test_orders").fetchone()[0] == 1
        assert connection.execute("SELECT status FROM test_orders").fetchone()[0] == "PROPOSED"


def test_tampering_and_other_roles_never_call_service(env):
    client, _, _, _, state, patients, _, _, _, order_input, match_input = env
    assert client.post("/intelligence/match", json=match_input | {"test_code": "changed"}).status_code == 409
    assert (
        client.post("/intelligence/match", json=match_input | {"authorized_records": []}).status_code == 422
    )
    assert (
        client.post("/intelligence/match", json=match_input | {"patient_id": patients[1]}).status_code == 403
    )
    for email in ["clerk.b@ilera.demo", "lab.a@ilera.demo", "admin.b@ilera.demo"]:
        login(client, email)
        assert client.post("/orders", json=order_input).status_code == 403
        assert client.post("/intelligence/match", json=match_input).status_code == 403
    assert state["calls"] == []


@pytest.mark.parametrize(
    "failure",
    [
        "timeout",
        "error",
        "invalid_json",
        "foreign_patient",
        "foreign_candidate",
        "foreign_evidence",
        "unsafe",
        "oversized",
    ],
)
def test_service_failures_return_safe_unavailable(env, failure):
    client, database, _, _, state, _, _, _, _, _, match_input = env

    def handler(request):
        if failure == "timeout":
            raise httpx.ReadTimeout("private upstream data")
        if failure == "error":
            return httpx.Response(500, text="private upstream data")
        if failure == "invalid_json":
            return httpx.Response(200, text="not json")
        if failure == "oversized":
            return httpx.Response(200, content=b"x" * 2_000_001)
        body = upstream_response(request)
        if failure == "foreign_patient":
            body["patient_ref"] = "other"
        if failure == "foreign_candidate":
            body["candidates"][0]["record_id"] = "other"
        if failure == "foreign_evidence":
            body["candidates"][0]["evidence_refs"] = ["other"]
        if failure == "unsafe":
            body["clinical_review_required"] = False
        return httpx.Response(200, json=body)

    state["handler"] = handler
    response = client.post("/intelligence/match", json=match_input)
    assert response.status_code == 200
    assert response.json()["status"] == "SERVICE_UNAVAILABLE"
    assert response.json()["candidates"] == []
    assert "private upstream data" not in response.text
    with database.connect() as connection:
        assert connection.execute("SELECT status FROM test_orders").fetchone()[0] == "PROPOSED"


@pytest.mark.parametrize("change", ["revoke", "expire", "logout", "facility_suspended"])
def test_access_rechecked_after_network_call(env, change):
    client, database, _, now, state, _, _, _, g, _, match_input = env

    def handler(request):
        with database.connect() as connection:
            if change == "revoke":
                connection.execute(
                    "UPDATE access_grants SET status='REVOKED' WHERE grant_id=?", (g["grant_id"],)
                )
            if change == "logout":
                connection.execute("UPDATE sessions SET revoked_at=1")
            if change == "facility_suspended":
                connection.execute(
                    "UPDATE facilities SET verification_status='UNVERIFIED' WHERE facility_id='fac_hospital_b'"
                )
        if change == "expire":
            now[0] += 1800
        return httpx.Response(200, json=upstream_response(request))

    state["handler"] = handler
    response = client.post("/intelligence/match", json=match_input)
    assert response.status_code in {401, 403}
    assert "candidates" not in response.json()


def test_missing_credentials_do_not_send_records(env):
    client, _, settings, _, state, _, _, _, _, _, match_input = env
    settings.intelligence_jwt_secret = None
    assert client.post("/intelligence/match", json=match_input).json()["status"] == "SERVICE_UNAVAILABLE"
    assert state["calls"] == []


def test_real_intelligence_service_contract(env):
    # Contract test runs the actual sibling service, including JWT verification and matching,
    # through an in-process HTTP transport. No external network or mocked model result.
    from ilera_intelligence.core.config import Settings as IntelligenceSettings
    from ilera_intelligence.core.config import get_settings
    from ilera_intelligence.main import create_app as create_intelligence

    client, _, _, _, state, _, _, results, _, _, match_input = env
    config = IntelligenceSettings(jwt_secret=SECRET)
    service = create_intelligence(config)
    service.dependency_overrides[get_settings] = lambda: config
    with TestClient(service) as intelligence:

        def handler(request):
            response = intelligence.post(
                "/api/v1/diagnostics/match",
                content=request.content,
                headers={
                    "Authorization": request.headers["authorization"],
                    "Content-Type": "application/json",
                },
            )
            return httpx.Response(response.status_code, content=response.content)

        state["handler"] = handler
        response = client.post("/intelligence/match", json=match_input)
    assert response.status_code == 200
    assert response.json()["status"] in {
        "REVIEW_REQUIRED",
        "UNVERIFIED_RECORD_AVAILABLE",
        "POTENTIAL_HISTORICAL_MATCH",
    }, response.text
    assert response.json()["candidates"][0]["result_id"] == results[0]["result_id"]
    assert response.json()["candidates"][0]["verification_status"] == "UNVERIFIED"
