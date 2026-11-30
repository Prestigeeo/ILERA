import json
import shutil
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from test_orders import env as order_env  # noqa: F401 - shared pytest fixture
from test_orders import login

from ilera_core.main import create_app


@pytest.fixture
def env(request):
    client, database, settings, now, state, patients, encounters, results, grant, order_input, match_input = (
        request.getfixturevalue("order_env")
    )
    # Upgrade the fixture's synthetic source record via an authorized attested submission.
    login(client, "lab.a@ilera.demo")
    verified = client.post(
        "/results",
        json={
            "patient_id": patients[0],
            "encounter_id": encounters[0],
            "test_code": "58410-2",
            "display_name": "CBC",
            "date": "2026-02-01",
            "value": "13.4",
            "unit": "g/dL",
            "specimen": "whole blood",
            "attested": True,
        },
    ).json()
    login(client, "clinician.b@ilera.demo")
    match = client.post("/intelligence/match", json=match_input)
    assert match.status_code == 200
    assert match.json()["candidates"][0]["result_id"] == verified["result_id"]
    payload = {
        "order_id": match_input["order_id"],
        "result_id": verified["result_id"],
        "outcome": "REUSED_PRIOR_RESULT",
        "reason": "Clinician reviewed the synthetic historical result",
        "otherwise_planned": True,
        "repeat_order_performed": False,
    }
    yield client, database, settings, now, state, patients, results, grant, order_input, match_input, payload


def post(client, payload, key="decision-1"):
    return client.post("/decisions", json=payload, headers={"Idempotency-Key": key})


def metrics(client):
    me_res = client.get("/auth/me")
    previous = me_res.json()["staff"]["email"] if me_res.status_code == 200 else None
    if previous != "admin.b@ilera.demo":
        login(client, "admin.b@ilera.demo")
    response = client.get("/impact")
    if previous and previous != "admin.b@ilera.demo":
        login(client, previous)
    assert response.status_code == 200, response.text
    data = response.json()
    return data, {m["key"]: m for m in data["metrics"]}


def test_decision_counts_once_and_survives_restart(env):
    client, database, settings, now, _, _, _, _, _, _, payload = env
    first = post(client, payload)
    assert first.status_code == 201, first.text
    decision = first.json()
    assert post(client, payload).json() == decision
    another = post(client, payload, "another-key")
    assert another.status_code == 409
    assert another.json()["existing_decision"]["decision_id"] == decision["decision_id"]
    assert post(client, payload | {"reason": "Changed reason"}).status_code == 409
    data, values = metrics(client)
    assert data["confirmed_avoided_tests"] == 1
    assert values["patient_savings_ngn"]["value"] == 4500
    assert values["patient_savings_ngn"]["classification"] == "Simulated"
    assert values["co2e_avoided"]["value"] is None
    assert values["consumables_avoided"]["value"] is None
    with TestClient(create_app(settings, lambda: now[0])) as restarted:
        login(restarted, "clinician.b@ilera.demo")
        assert post(restarted, payload).json() == decision
        assert metrics(restarted)[0]["confirmed_avoided_tests"] == 1
    with database.connect() as connection:
        assert connection.execute("SELECT status FROM test_orders").fetchone()[0] == "DECIDED"
        events = [dict(r) for r in connection.execute("SELECT * FROM audit_events")]
        assert sum(e["action"] == "CLINICIAN_DECISION_RECORDED" for e in events) == 1
        assert payload["reason"] not in json.dumps(events)


def test_resource_estimates_require_confirmation_and_snapshot(env):
    client, database, _, _, _, _, _, _, _, _, payload = env
    response = post(client, payload | {"standalone_collection_avoided": True})
    assert response.status_code == 201
    impact = response.json()["impact"]
    assert impact["coefficient_version"] == "ilera-impact-coeff-v1.0"
    assert len(impact["artifact_sha256"]) == 64
    assert impact["values"]["co2e_avoided"] == "116.0000"
    _, values = metrics(client)
    assert values["co2e_avoided"]["value"] == 116
    assert values["consumables_avoided"]["value"] == 1
    assert values["waste_mass_grams"]["value"] is None
    with database.connect() as connection:
        saved = json.loads(connection.execute("SELECT impact_json FROM decisions").fetchone()[0])
        assert saved == impact


@pytest.mark.parametrize(
    "changes",
    [
        {"otherwise_planned": False},
        {"repeat_order_performed": True},
        {"repeat_order_performed": None},
        {"result_id": None},
        {"reason": " "},
        {"otherwise_planned": "true"},
        {"unit_price_ngn": 100000},
    ],
)
def test_invalid_confirmations_never_count(env, changes):
    client, _, _, _, _, _, _, _, _, _, payload = env
    assert post(client, payload | changes).status_code == 422
    assert metrics(client)[0]["confirmed_avoided_tests"] == 0


def test_result_must_be_authorized_verified_and_matched(env):
    client, database, _, _, _, _, results, _, _, _, payload = env
    assert post(client, payload | {"result_id": results[1]["result_id"]}).status_code == 404
    assert post(client, payload | {"result_id": results[0]["result_id"]}).status_code == 409
    with database.connect() as connection:
        connection.execute("DELETE FROM matched_candidates")
    response = post(client, payload)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "MATCH_REVIEW_REQUIRED"
    assert metrics(client)[0]["confirmed_avoided_tests"] == 0


@pytest.mark.parametrize("outcome", ["REPEAT_CLINICALLY_NECESSARY", "DEFERRED", "REJECTED_PRIOR_RESULT"])
def test_other_decisions_have_no_savings(env, outcome):
    client, _, _, _, _, _, _, _, _, _, payload = env
    response = post(
        client, payload | {"outcome": outcome, "otherwise_planned": False, "repeat_order_performed": None}
    )
    assert response.status_code == 201, response.text
    data, values = metrics(client)
    assert data["confirmed_avoided_tests"] == 0
    assert data["decision_breakdown"][outcome.lower()] == 1
    assert values["patient_savings_ngn"]["value"] == 0


def test_concurrent_decisions_with_distinct_keys(env):
    client, _, _, _, _, _, _, _, _, _, payload = env
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda key: post(client, payload, key), ["key-a", "key-b"]))
    assert sorted(r.status_code for r in responses) == [201, 409]
    assert metrics(client)[0]["confirmed_avoided_tests"] == 1


def test_correction_replaces_totals_retains_history_and_retries(env):
    client, _, _, _, _, _, _, _, _, _, payload = env
    first = post(client, payload).json()
    correction = {
        "reason": "Corrected workflow confirmation",
        "decision": payload
        | {
            "outcome": "REPEAT_CLINICALLY_NECESSARY",
            "otherwise_planned": False,
            "repeat_order_performed": None,
        },
    }
    url = f"/decisions/{first['decision_id']}/correct"
    headers = {"Idempotency-Key": "correction-1"}
    response = client.post(url, json=correction, headers=headers)
    assert response.status_code == 201, response.text
    corrected = response.json()
    assert corrected["previous_decision_id"] == first["decision_id"]
    assert client.post(url, json=correction, headers=headers).json() == corrected
    data, _ = metrics(client)
    assert data["confirmed_avoided_tests"] == 0
    assert data["clinically_necessary_repeats"] == 1
    original = client.get(f"/decisions/{first['decision_id']}").json()
    assert original["active"] is False
    assert original["outcome"] == "REUSED_PRIOR_RESULT"
    assert post(client, payload).json()["active"] is False
    history = client.get(f"/orders/{payload['order_id']}/decisions").json()
    assert len(history["decisions"]) == 2
    assert history["changes"][0]["reason"] == correction["reason"]
    assert client.post(url, json=correction, headers={"Idempotency-Key": "new-key"}).status_code == 409


def test_failed_correction_rolls_back_active_decision(env):
    client, _, _, _, _, _, results, _, _, _, payload = env
    first = post(client, payload).json()
    correction = {
        "reason": "Wrong patient reference",
        "decision": payload | {"result_id": results[1]["result_id"]},
    }
    response = client.post(
        f"/decisions/{first['decision_id']}/correct",
        json=correction,
        headers={"Idempotency-Key": "bad-correction"},
    )
    assert response.status_code == 404
    assert client.get(f"/decisions/{first['decision_id']}").json()["active"] is True
    assert metrics(client)[0]["confirmed_avoided_tests"] == 1


def test_reversal_removes_savings_and_reopens_order(env):
    client, database, _, _, _, _, _, _, _, match_input, payload = env
    first = post(client, payload).json()
    url = f"/decisions/{first['decision_id']}/reverse"
    headers = {"Idempotency-Key": "reverse-1"}
    reason = {"reason": "Repeat was subsequently performed"}
    response = client.post(url, json=reason, headers=headers)
    assert response.status_code == 200
    assert client.post(url, json=reason, headers=headers).json() == response.json()
    assert client.post(url, json=reason, headers={"Idempotency-Key": "different"}).status_code == 409
    assert metrics(client)[0]["confirmed_avoided_tests"] == 0
    assert post(client, payload).json()["active"] is False
    assert post(client, payload, "fresh-decision").status_code == 409  # matching evidence cleared
    with database.connect() as connection:
        assert connection.execute("SELECT status FROM test_orders").fetchone()[0] == "PROPOSED"
    assert client.post("/intelligence/match", json=match_input).status_code == 200
    assert post(client, payload, "fresh-decision").status_code == 201
    assert metrics(client)[0]["confirmed_avoided_tests"] == 1


def test_revoked_grant_blocks_decision_and_replay(env):
    client, _, _, _, _, _, _, g, _, _, payload = env
    first = post(client, payload).json()
    client.post(f"/grants/{g['grant_id']}/revoke")
    assert post(client, payload).status_code == 403
    assert client.get(f"/decisions/{first['decision_id']}").status_code == 403
    assert (
        client.post(
            f"/decisions/{first['decision_id']}/reverse",
            json={"reason": "Correction"},
            headers={"Idempotency-Key": "revoked"},
        ).status_code
        == 403
    )
    assert metrics(client)[0]["confirmed_avoided_tests"] == 1  # prior authorized workflow fact remains


def test_roles_and_facility_impact_isolation(env):
    client, database, _, _, _, _, _, _, _, _, payload = env
    first = post(client, payload).json()
    login(client, "admin.b@ilera.demo")
    assert metrics(client)[0]["confirmed_avoided_tests"] == 1
    assert post(client, payload, "admin").status_code == 403
    assert client.get(f"/decisions/{first['decision_id']}").status_code == 403
    with database.connect() as connection:
        connection.execute("UPDATE staff SET facility_id='fac_hospital_a' WHERE staff_id='stf_admin_b'")
    assert client.get("/impact?facility_id=fac_hospital_b").json()["confirmed_avoided_tests"] == 0
    for email in ["clerk.b@ilera.demo", "lab.a@ilera.demo", "clinician.b@ilera.demo"]:
        login(client, email)
        assert client.get("/impact").status_code == 403
        if email != "clinician.b@ilera.demo":
            assert post(client, payload, email).status_code == 403


def test_coefficient_change_does_not_rewrite_saved_impact(env, tmp_path):
    client, _, settings, now, _, _, _, _, _, _, payload = env
    first = post(client, payload).json()
    directory = tmp_path / "new-reference"
    shutil.copytree(settings.reference_data_dir, directory)
    path = directory / "impact_coefficients.json"
    registry = json.loads(path.read_text())
    registry["version"] = "test-next-version"
    registry["coefficients"]["ILERA_CBC"]["proxy_price_ngn"] = 999999
    path.write_text(json.dumps(registry))
    settings.reference_data_dir = directory
    with TestClient(create_app(settings, lambda: now[0])) as restarted:
        login(restarted, "clinician.b@ilera.demo")
        assert metrics(restarted)[1]["patient_savings_ngn"]["value"] == 4500
        assert restarted.get(f"/decisions/{first['decision_id']}").json()["impact"] == first["impact"]


def test_partial_coverage_is_not_presented_as_complete_total(env):
    client, _, _, _, _, _, _, _, order_input, _, payload = env
    assert post(client, payload | {"standalone_collection_avoided": True}).status_code == 201
    second_order = client.post(
        "/orders", json=order_input | {"test_code": "unknown-code", "test_name": "Unknown synthetic test"}
    ).json()
    assert (
        client.post(
            "/intelligence/match",
            json={"order_id": second_order["order_id"], "patient_id": order_input["patient_id"]},
        ).status_code
        == 200
    )
    assert (
        post(client, payload | {"order_id": second_order["order_id"]}, "unknown-decision").status_code == 201
    )
    data, values = metrics(client)
    assert data["confirmed_avoided_tests"] == 2
    assert values["patient_savings_ngn"]["value"] is None
    assert values["patient_savings_ngn"]["classification"] == "Unavailable"
    assert "1/2" in values["patient_savings_ngn"]["methodology_note"]


def test_missing_idempotency_key_rejected(env):
    client, _, _, _, _, _, _, _, _, _, payload = env
    assert client.post("/decisions", json=payload).status_code == 422


def test_concurrent_correction_and_reversal_are_serialized(env):
    client, database, _, _, _, _, _, _, _, _, payload = env
    first = post(client, payload).json()
    base = f"/decisions/{first['decision_id']}"
    correction = {
        "reason": "Necessary repeat confirmed",
        "decision": payload
        | {
            "outcome": "REPEAT_CLINICALLY_NECESSARY",
            "otherwise_planned": False,
            "repeat_order_performed": None,
        },
    }
    with ThreadPoolExecutor(max_workers=2) as pool:
        correcting = pool.submit(
            client.post, base + "/correct", json=correction, headers={"Idempotency-Key": "race-correct"}
        )
        reversing = pool.submit(
            client.post,
            base + "/reverse",
            json={"reason": "Original decision withdrawn"},
            headers={"Idempotency-Key": "race-reverse"},
        )
        statuses = [correcting.result().status_code, reversing.result().status_code]
    assert 409 in statuses
    assert sum(status in {200, 201} for status in statuses) == 1
    assert metrics(client)[0]["confirmed_avoided_tests"] == 0
    with database.connect() as connection:
        assert (
            connection.execute(
                "SELECT count(*) FROM decision_changes WHERE decision_id=?", (first["decision_id"],)
            ).fetchone()[0]
            == 1
        )
