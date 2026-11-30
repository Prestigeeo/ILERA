"""Strict Patient Portal isolation and OTP confidentiality tests."""

from fastapi.testclient import TestClient
from test_auth import PASSWORD, login
from test_identity import PATIENT

from ilera_core.config import Settings
from ilera_core.db import Database
from ilera_core.main import create_app
from ilera_core.seed import seed_demo


def test_otp_never_exposed_to_staff_and_patient_portal_flow(tmp_path):
    # Default Settings() has expose_staff_otp=False
    settings = Settings(database_path=tmp_path / "portal.sqlite3", login_limit=20)
    database = Database(settings.database_path)
    seed_demo(database, PASSWORD)
    now = [1_800_000_000.0]
    app = create_app(settings, lambda: now[0])

    with TestClient(app) as staff_client, TestClient(app) as patient_client:
        # 1. Clerk enrolls a patient at OAUTHC
        assert login(staff_client, "clerk.a@ilera.demo").status_code == 200
        enrolled = staff_client.post("/patients", json=PATIENT)
        assert enrolled.status_code == 201
        patient_id = enrolled.json()["patient_id"]

        # 2. Clinician at Hospital B requests access
        assert login(staff_client, "clinician.b@ilera.demo").status_code == 200
        req_res = staff_client.post(
            "/access-requests",
            json={
                "patient_id": patient_id,
                "scope": ["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"],
                "purpose": "Diagnostic review",
            },
        )
        assert req_res.status_code == 201
        req_data = req_res.json()
        # CRITICAL: Access code must NEVER be returned to hospital staff!
        assert "simulated_otp" not in req_data
        poll_data = staff_client.get(f"/access-requests/{req_data['grant_id']}").json()
        assert "simulated_otp" not in poll_data

        # 3. Staff cookie cannot access Patient Portal
        assert staff_client.get("/patient-auth/me").status_code == 401
        assert staff_client.get("/patient/me/records").status_code == 401

        # 4. Patient signs in with Health ID + DOB + last 4 digits of phone
        bad_login = patient_client.post(
            "/patient-auth/login",
            json={"health_id": patient_id, "dob": PATIENT["dob"], "phone": "0000"},
        )
        assert bad_login.status_code == 401

        ok_login = patient_client.post(
            "/patient-auth/login",
            json={"health_id": patient_id, "dob": PATIENT["dob"], "phone": PATIENT["phone"][-4:]},
        )
        assert ok_login.status_code == 200
        assert ok_login.json()["patient"]["patient_id"] == patient_id

        # 5. Patient cookie cannot access ANY staff/admin routes
        assert patient_client.get("/auth/me").status_code == 401
        assert patient_client.get("/audit").status_code == 401
        assert patient_client.get("/impact").status_code == 401
        assert patient_client.get(f"/patients/{patient_id}").status_code == 401

        # 6. Patient sees their pending request WITH the 6-digit approval_code
        records = patient_client.get("/patient/me/records")
        assert records.status_code == 200
        pending = records.json()["access_requests"]
        assert len(pending) == 1
        code = pending[0]["approval_code"]
        assert code is not None and len(code) == 6 and code.isdigit()

        # 7. Patient reads code to staff -> staff submits code -> grant approved
        approved = staff_client.post(
            f"/access-requests/{req_data['grant_id']}/approve",
            json={"otp_code": code, "duration_minutes": 30},
        )
        assert approved.status_code == 200
        assert approved.json()["status"] == "APPROVED"

        # 8. Patient can revoke active grant directly from Patient Portal
        revoked = patient_client.post(f"/patient/me/grants/{req_data['grant_id']}/revoke")
        assert revoked.status_code == 200
        assert revoked.json()["status"] == "REVOKED"
        assert staff_client.get(f"/patients/{patient_id}/summary").status_code == 403

        # 9. Patient can also approve a new request directly from Patient Portal
        req2 = staff_client.post(
            "/access-requests",
            json={
                "patient_id": patient_id,
                "scope": ["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"],
                "purpose": "Diagnostic review",
            },
        ).json()
        direct_approve = patient_client.post(
            f"/patient/me/access-requests/{req2['grant_id']}/approve",
            json={"duration_minutes": 30},
        )
        assert direct_approve.status_code == 200
        assert direct_approve.json()["status"] == "APPROVED"
        assert staff_client.get(f"/patients/{patient_id}/summary").status_code == 200


def test_emergency_lookup_and_emergency_access_clinician_only(tmp_path):
    settings = Settings(database_path=tmp_path / "emergency.sqlite3", login_limit=30)
    database = Database(settings.database_path)
    seed_demo(database, PASSWORD)
    now = [1_800_000_000.0]
    app = create_app(settings, lambda: now[0])

    with TestClient(app) as staff_client, TestClient(app) as patient_client:
        # Enroll patient as clerk A
        assert login(staff_client, "clerk.a@ilera.demo").status_code == 200
        patient_id = staff_client.post("/patients", json=PATIENT).json()["patient_id"]

        # Non-clinicians cannot use emergency search or emergency access
        for email in ("clerk.a@ilera.demo", "lab.a@ilera.demo", "admin.b@ilera.demo"):
            assert login(staff_client, email).status_code == 200
            assert staff_client.get("/patients/emergency-search", params={"q": "Synthetic"}).status_code == 403
            assert (
                staff_client.post(
                    "/access-requests/emergency",
                    json={
                        "patient_id": patient_id,
                        "category": "Unconscious or unable to consent",
                        "reason": "Patient unconscious in A&E trauma bay.",
                        "attested": True,
                    },
                ).status_code
                == 403
            )

        # Clinician can search by name/phone without card
        assert login(staff_client, "clinician.b@ilera.demo").status_code == 200
        search = staff_client.get("/patients/emergency-search", params={"q": PATIENT["phone"][-4:]})
        assert search.status_code == 200
        matches = search.json()
        assert len(matches) == 1
        assert matches[0]["patient_id"] == patient_id

        # Clinician activates 30-min Emergency Access
        em = staff_client.post(
            "/access-requests/emergency",
            json={
                "patient_id": patient_id,
                "category": "Unconscious or unable to consent",
                "reason": "Patient arrived unconscious in A&E; need urgent history.",
                "attested": True,
                "duration_minutes": 30,
            },
        )
        assert em.status_code == 201
        em_grant = em.json()
        assert em_grant["status"] == "APPROVED"
        assert em_grant["is_emergency"] is True
        assert "Unconscious" in em_grant["emergency_reason"]

        # Doctor immediately sees patient summary
        assert staff_client.get(f"/patients/{patient_id}/summary").status_code == 200

        # Facility Admin sees emergency count on dashboard + red event in audit trail
        assert login(staff_client, "admin.b@ilera.demo").status_code == 200
        impact = staff_client.get("/impact").json()
        assert impact["facility_overview"]["emergency_access_count"] == 1
        audit_events = staff_client.get("/audit", params={"action": "EMERGENCY_ACCESS"}).json()["events"]
        assert len(audit_events) == 1
        assert audit_events[0]["action"] == "EMERGENCY_ACCESS_GRANTED"

        # Patient sees emergency access transparently in Patient Portal and can revoke it
        assert (
            patient_client.post(
                "/patient-auth/login",
                json={"health_id": patient_id, "dob": PATIENT["dob"], "phone": PATIENT["phone"][-4:]},
            ).status_code
            == 200
        )
        portal_grants = patient_client.get("/patient/me/records").json()["access_requests"]
        assert portal_grants[0]["is_emergency"] is True
        assert "A&E" in portal_grants[0]["emergency_reason"]
        assert patient_client.post(f"/patient/me/grants/{em_grant['grant_id']}/revoke").status_code == 200
