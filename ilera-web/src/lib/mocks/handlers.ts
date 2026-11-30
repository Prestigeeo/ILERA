import { delay, http, HttpResponse } from "msw";
import { getApiBaseUrl } from "@/lib/api/client";
import { DEMO_ACCOUNTS } from "./fixtures/seed";
import {
  clearMockSession,
  computeMockImpact,
  computeMockMatch,
  findValidGrant,
  getMockState,
  getStaffFromToken,
  processMockDecision,
  recordAudit,
  resetMockStore,
  setMockStaff,
} from "./store";
import { calculateAgeBand } from "@/lib/format/date";
import { maskPatientId } from "@/lib/format/ids";
import type { AccessGrant, DecisionInput, DiagnosticResult, GrantScope, Patient } from "@/types/domain";

const MOCK_DELAY_MS = process.env.NODE_ENV === "test" ? 0 : 120;

// Scope all MSW handlers strictly to the backend API origin so Next.js App Router
// navigations and RSC requests on localhost:3000 (e.g. /patients/:id, /patients/new, /audit)
// are never intercepted.
const api = (path: string) => `${getApiBaseUrl()}${path}`;

async function maybeDelay() {
  if (MOCK_DELAY_MS > 0) {
    await delay(MOCK_DELAY_MS);
  }
}

export const handlers = [
  // ---- Auth ----
  http.post(api("/auth/login"), async ({ request }) => {
    await maybeDelay();
    const body = (await request.json()) as { email?: string; password?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    const account = DEMO_ACCOUNTS.find(
      (a) => a.email.toLowerCase() === email && a.password === password
    );
    if (!account) {
      return HttpResponse.json(
        { code: "INVALID_CREDENTIALS", message: "Check your email or password." },
        { status: 401 }
      );
    }
    const { password: _p, label: _l, ...staff } = account;
    void _p;
    void _l;
    setMockStaff(staff);
    return HttpResponse.json({
      staff,
      token: `mock_tok_${staff.staff_id}`,
    });
  }),

  http.post(api("/auth/logout"), async () => {
    await maybeDelay();
    clearMockSession();
    return HttpResponse.json({ ok: true });
  }),

  http.get(api("/auth/me"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) {
      return HttpResponse.json(
        { code: "AUTH_MISSING", message: "Not signed in." },
        { status: 401 }
      );
    }
    return HttpResponse.json({
      staff,
      token: `mock_tok_${staff.staff_id}`,
    });
  }),

  // ---- Patient Enrollment & Lookup ----
  http.post(api("/patients"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "REGISTRATION_CLERK" && staff.role !== "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as {
      name?: string;
      dob?: string;
      sex?: string;
      phone?: string;
      address?: string;
      next_of_kin?: string;
      override_duplicate?: boolean;
      duplicate_override_reason?: string;
    };

    if (!body.name || !body.dob) {
      return HttpResponse.json(
        {
          code: "VALIDATION_ERROR",
          field_errors: {
            name: !body.name ? "Enter the patient's full name." : "",
            dob: !body.dob ? "Enter date of birth." : "",
          },
        },
        { status: 422 }
      );
    }

    const state = getMockState();
    const duplicates = state.patients.filter(
      (p) =>
        p.name.toLowerCase().includes(body.name!.trim().toLowerCase()) ||
        (p.dob === body.dob && p.phone === body.phone)
    );

    if (duplicates.length > 0 && !body.override_duplicate) {
      return HttpResponse.json(
        {
          code: "DUPLICATE_PATIENT",
          message: "This patient may already be enrolled.",
          duplicates: duplicates.map((d) => ({
            patient_id: d.patient_id,
            masked_id: maskPatientId(d.patient_id),
            name: d.name,
            dob: d.dob,
          })),
        },
        { status: 409 }
      );
    }

    const randomPart1 = String(Math.floor(1000 + Math.random() * 9000));
    const randomPart2 = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, "X");
    const nowIso = new Date().toISOString();
    const newPatient: Patient = {
      patient_id: `ILR-${randomPart1}-${randomPart2}`,
      name: body.name.trim(),
      dob: body.dob,
      sex: body.sex,
      phone: body.phone,
      address: body.address,
      next_of_kin: body.next_of_kin,
      card_ref: "",
      card_status: "ACTIVE",
      issued_at: nowIso,
      issuer_facility: staff.facility_name,
      card_history: [],
    };
    state.patients.unshift(newPatient);
    recordAudit(staff, "PATIENT_ENROLLED", newPatient.patient_id);
    return HttpResponse.json(newPatient, { status: 201 });
  }),

  http.get(api("/patients/resolve"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });

    const url = new URL(request.url);
    const cardRef = url.searchParams.get("card_ref")?.trim();
    const healthId = url.searchParams.get("health_id")?.trim().toUpperCase();
    const state = getMockState();

    let patient: Patient | undefined;
    let resolvedCardRef = "";
    let resolvedCardStatus: Patient["card_status"] = "ACTIVE";

    if (cardRef) {
      for (const p of state.patients) {
        if (p.card_ref === cardRef) {
          patient = p;
          resolvedCardRef = p.card_ref;
          resolvedCardStatus = p.card_status;
          break;
        }
        const historic = p.card_history?.find((h) => h.card_ref === cardRef);
        if (historic) {
          patient = p;
          resolvedCardRef = historic.card_ref;
          resolvedCardStatus = historic.status;
          break;
        }
      }
    } else if (healthId) {
      patient = state.patients.find((p) => p.patient_id.toUpperCase() === healthId);
      if (patient) {
        resolvedCardRef = patient.card_ref || "unissued";
        resolvedCardStatus = patient.card_status;
      }
    }

    if (!patient) {
      return HttpResponse.json(
        { code: "NOT_FOUND", message: "Card not recognised. Try manual ID entry." },
        { status: 404 }
      );
    }

    recordAudit(staff, cardRef ? "CARD_SCANNED" : "HEALTH_ID_LOOKUP", patient.patient_id);
    return HttpResponse.json({
      patient_id: patient.patient_id,
      name: patient.name,
      age_band: calculateAgeBand(patient.dob),
      card_ref: resolvedCardRef,
      card_status: resolvedCardStatus,
      issuer_facility: patient.issuer_facility ?? "Hospital A — Ikeja Community Health Center (Synthetic)",
      issued_at: patient.issued_at,
    });
  }),

  http.get(api("/patients/:id/active-grant"), async ({ params, request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    const patientId = String(params.id);
    const grant = findValidGrant(patientId, staff);
    if (!grant) return HttpResponse.json(null);
    return HttpResponse.json({ ...grant, server_time: new Date().toISOString() });
  }),

  http.get(api("/patients/:id/summary"), async ({ params, request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });

    const patientId = String(params.id);
    const state = getMockState();
    const patient = state.patients.find((p) => p.patient_id === patientId);
    if (!patient) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });

    // Strict server-side authorization enforcement:
    // Registration clerks can NEVER receive clinical results.
    const grant = findValidGrant(patientId, staff);
    if (!grant) {
      return HttpResponse.json(
        { code: "GRANT_REQUIRED", message: "Active patient consent grant is required." },
        { status: 403 }
      );
    }

    if (staff.role === "REGISTRATION_CLERK") {
      if (!grant.scope.includes("DEMOGRAPHICS")) {
        return HttpResponse.json({ code: "INSUFFICIENT_SCOPE" }, { status: 403 });
      }
      recordAudit(staff, "DEMOGRAPHICS_VIEWED", patientId);
      return HttpResponse.json({
        patient_id: patient.patient_id,
        demographics: {
          name: patient.name,
          dob: patient.dob,
          sex: patient.sex,
          phone: patient.phone,
          address: patient.address,
        },
        results: [],
      });
    }

    if (!grant.scope.includes("DIAGNOSTIC_RESULTS")) {
      return HttpResponse.json({ code: "INSUFFICIENT_SCOPE" }, { status: 403 });
    }

    const results = state.results
      .filter((r) => r.patient_id === patientId)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    recordAudit(staff, "CLINICAL_HISTORY_VIEWED", patientId);

    const summaryItems = results.map((r) => ({
      category: "diagnostic_result",
      statement: `${r.display_name}: ${r.value ?? "Value not recorded"}${r.unit ? ` ${r.unit}` : ""} (${r.source})`,
      recorded_date: r.date,
      verification_status: r.verification_status,
      evidence_refs: [r.result_id],
    }));

    return HttpResponse.json({
      patient_id: patient.patient_id,
      demographics: {
        name: patient.name,
        dob: patient.dob,
        sex: patient.sex,
        phone: patient.phone,
        address: patient.address,
      },
      results,
      summary_items: summaryItems,
      missing_information: [
        "Allergies: Unknown (no authorized allergy records provided).",
        "Current medications: Unknown (no authorized medication records provided).",
      ],
      conflicting_information: [],
    });
  }),

  http.get(api("/patients/:id"), async ({ params, request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });

    const patientId = String(params.id);
    const patient = getMockState().patients.find((p) => p.patient_id === patientId);
    if (!patient) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });
    return HttpResponse.json(patient);
  }),

  // ---- Cards ----
  http.post(api("/cards"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "REGISTRATION_CLERK" && staff.role !== "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as { patient_id?: string };
    const patient = getMockState().patients.find((p) => p.patient_id === body.patient_id);
    if (!patient) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });

    const nowIso = new Date().toISOString();
    const cardRef = patient.card_ref || `crd_syn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    patient.card_ref = cardRef;
    patient.card_status = "ACTIVE";
    patient.issued_at = nowIso;
    patient.issuer_facility = staff.facility_name;
    patient.card_history = [
      ...(patient.card_history ?? []),
      {
        card_ref: cardRef,
        status: "ACTIVE",
        issued_at: nowIso,
        revoked_at: null,
        issuer_facility: staff.facility_name,
      },
    ];
    recordAudit(staff, "CARD_ISSUED", patient.patient_id);

    return HttpResponse.json({
      patient_id: patient.patient_id,
      card_ref: cardRef,
      card_status: "ACTIVE",
      issued_at: nowIso,
      issuer_facility: staff.facility_name,
      qr_payload: cardRef,
      card_history: patient.card_history,
    });
  }),

  http.post(api("/cards/:id/revoke"), async ({ params, request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "REGISTRATION_CLERK" && staff.role !== "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const cardRef = String(params.id);
    const patient = getMockState().patients.find((p) => p.card_ref === cardRef);
    if (!patient) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });

    const nowIso = new Date().toISOString();
    patient.card_status = "REVOKED";
    patient.card_history = (patient.card_history ?? []).map((entry) =>
      entry.card_ref === cardRef ? { ...entry, status: "REVOKED", revoked_at: nowIso } : entry
    );
    recordAudit(staff, "CARD_REVOKED", patient.patient_id);

    return HttpResponse.json({
      patient_id: patient.patient_id,
      card_ref: patient.card_ref,
      card_status: "REVOKED",
      issued_at: patient.issued_at,
      issuer_facility: patient.issuer_facility ?? staff.facility_name,
      qr_payload: patient.card_ref,
      card_history: patient.card_history,
    });
  }),

  http.post(api("/cards/:id/reissue"), async ({ params, request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "REGISTRATION_CLERK" && staff.role !== "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const oldCardRef = String(params.id);
    const patient = getMockState().patients.find(
      (p) => p.card_ref === oldCardRef || p.card_history?.some((h) => h.card_ref === oldCardRef)
    );
    if (!patient) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });

    const nowIso = new Date().toISOString();
    const newCardRef = `crd_syn_re_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    // Ensure old card is marked revoked in history
    const updatedHistory = (patient.card_history ?? []).map((entry) =>
      entry.status === "ACTIVE" || entry.status === "REISSUED"
        ? { ...entry, status: "REVOKED" as const, revoked_at: entry.revoked_at ?? nowIso }
        : entry
    );
    updatedHistory.unshift({
      card_ref: newCardRef,
      status: "REISSUED",
      issued_at: nowIso,
      revoked_at: null,
      issuer_facility: staff.facility_name,
    });

    patient.card_ref = newCardRef;
    patient.card_status = "REISSUED";
    patient.issued_at = nowIso;
    patient.issuer_facility = staff.facility_name;
    patient.card_history = updatedHistory;

    recordAudit(staff, "CARD_REISSUED", patient.patient_id);

    return HttpResponse.json({
      patient_id: patient.patient_id,
      card_ref: newCardRef,
      card_status: "REISSUED",
      issued_at: nowIso,
      issuer_facility: staff.facility_name,
      qr_payload: newCardRef,
      card_history: patient.card_history,
    });
  }),

  // ---- Access Requests & Grants ----
  http.post(api("/access-requests"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role === "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as {
      patient_id: string;
      scope: GrantScope[];
      purpose: string;
    };
    const nowIso = new Date().toISOString();
    const id = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const otp = String(Math.floor(100000 + Math.random() * 900000));

    const grant: AccessGrant = {
      grant_id: id,
      request_id: id,
      patient_id: body.patient_id,
      facility_id: staff.facility_id,
      facility_name: staff.facility_name,
      actor_id: staff.staff_id,
      actor_name: staff.name,
      actor_role: staff.role,
      scope: body.scope,
      purpose: body.purpose,
      expires_at: null,
      status: "PENDING",
      server_time: nowIso,
      simulated_otp: otp,
      created_at: nowIso,
    };

    getMockState().grants.unshift(grant);
    recordAudit(staff, "ACCESS_REQUESTED", body.patient_id);
    return HttpResponse.json(grant, { status: 201 });
  }),

  http.get(api("/access-requests/:id"), async ({ params }) => {
    await maybeDelay();
    const id = String(params.id);
    const grant = getMockState().grants.find((g) => g.grant_id === id || g.request_id === id);
    if (!grant) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });
    if (
      grant.status === "APPROVED" &&
      grant.expires_at &&
      new Date(grant.expires_at).getTime() <= Date.now()
    ) {
      grant.status = "EXPIRED";
    }
    return HttpResponse.json({ ...grant, server_time: new Date().toISOString() });
  }),

  http.post(api("/access-requests/:id/approve"), async ({ params, request }) => {
    await maybeDelay();
    const id = String(params.id);
    const grant = getMockState().grants.find((g) => g.grant_id === id || g.request_id === id);
    if (!grant) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });

    const body = (await request.json().catch(() => ({}))) as {
      otp_code?: string;
      duration_minutes?: number;
    };

    if (body.otp_code && grant.simulated_otp && body.otp_code.trim() !== grant.simulated_otp) {
      return HttpResponse.json(
        {
          code: "VALIDATION_ERROR",
          message: "The 6-digit code does not match. Ask the patient to confirm the code.",
          field_errors: { otp_code: "Code does not match." },
        },
        { status: 422 }
      );
    }

    const durationMins = body.duration_minutes ?? 30;
    const now = Date.now();
    grant.status = "APPROVED";
    grant.expires_at = new Date(now + durationMins * 60_000).toISOString();
    grant.server_time = new Date(now).toISOString();

    const actor = DEMO_ACCOUNTS.find((a) => a.staff_id === grant.actor_id);
    if (actor) {
      recordAudit(actor, "ACCESS_APPROVED", grant.patient_id);
    }
    return HttpResponse.json(grant);
  }),

  http.post(api("/access-requests/:id/deny"), async ({ params }) => {
    await maybeDelay();
    const id = String(params.id);
    const grant = getMockState().grants.find((g) => g.grant_id === id || g.request_id === id);
    if (!grant) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });

    grant.status = "DENIED";
    grant.expires_at = null;
    grant.server_time = new Date().toISOString();

    const actor = DEMO_ACCOUNTS.find((a) => a.staff_id === grant.actor_id);
    if (actor) {
      recordAudit(actor, "ACCESS_DENIED", grant.patient_id);
    }
    return HttpResponse.json(grant);
  }),

  http.post(api("/grants/:id/revoke"), async ({ params, request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });

    const id = String(params.id);
    const grant = getMockState().grants.find((g) => g.grant_id === id);
    if (!grant) return HttpResponse.json({ code: "NOT_FOUND" }, { status: 404 });

    grant.status = "REVOKED";
    grant.server_time = new Date().toISOString();
    recordAudit(staff, "ACCESS_REVOKED", grant.patient_id);
    return HttpResponse.json(grant);
  }),

  // ---- Encounters ----
  http.get(api("/patients/:id/encounters"), async ({ params, request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role === "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }
    const patientId = decodeURIComponent(String(params.id));
    const list = getMockState().encounters.filter(
      (e) => e.patient_id === patientId && e.facility_id === staff.facility_id
    );
    return HttpResponse.json(list);
  }),

  http.post(api("/encounters"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "REGISTRATION_CLERK" && staff.role !== "CLINICIAN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as {
      patient_id: string;
      visit_type: string;
      department: string;
      presenting_complaint: string;
      registration_duration_seconds?: number;
      registration_mode?: "card_assisted" | "manual_reentry";
    };

    const grant = findValidGrant(body.patient_id, staff, "DEMOGRAPHICS");
    if (!grant && staff.role === "REGISTRATION_CLERK") {
      return HttpResponse.json({ code: "GRANT_REQUIRED" }, { status: 403 });
    }

    const state = getMockState();
    const encounter = {
      encounter_id: `ENC-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      patient_id: body.patient_id,
      facility_id: staff.facility_id,
      visit_type: body.visit_type,
      department: body.department,
      presenting_complaint: body.presenting_complaint,
      created_at: new Date().toISOString(),
      registration_duration_seconds: body.registration_duration_seconds,
      registration_mode: body.registration_mode,
    };

    state.encounters.unshift(encounter);
    if (typeof body.registration_duration_seconds === "number" && body.registration_duration_seconds > 0) {
      if (body.registration_mode === "manual_reentry") {
        state.manualRegistrationDurations.push(body.registration_duration_seconds);
      } else {
        state.cardRegistrationDurations.push(body.registration_duration_seconds);
      }
    }
    recordAudit(staff, "ENCOUNTER_CREATED", body.patient_id);
    return HttpResponse.json(encounter, { status: 201 });
  }),

  // ---- Lab Results ----
  http.post(api("/results"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "LAB_PERSONNEL") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as {
      patient_id: string;
      test_code: string;
      display_name: string;
      date: string;
      value: string;
      unit: string;
      specimen?: string;
      report?: string;
      attested: boolean;
    };

    const grant = findValidGrant(body.patient_id, staff);
    if (!grant) {
      return HttpResponse.json({ code: "GRANT_REQUIRED" }, { status: 403 });
    }

    if (!body.attested) {
      return HttpResponse.json(
        {
          code: "VALIDATION_ERROR",
          field_errors: { attested: "Laboratory attestation is required." },
        },
        { status: 422 }
      );
    }

    const result: DiagnosticResult = {
      result_id: `res_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      patient_id: body.patient_id,
      test_code: body.test_code,
      display_name: body.display_name,
      date: body.date,
      value: body.value,
      unit: body.unit,
      specimen: body.specimen,
      report: body.report,
      source: staff.facility_name,
      verification_status: "VERIFIED",
      recorded_at: new Date().toISOString(),
    };

    getMockState().results.unshift(result);
    recordAudit(staff, "RESULT_SUBMITTED", body.patient_id);
    return HttpResponse.json(result, { status: 201 });
  }),

  // ---- Orders & Diagnostic Matching ----
  http.post(api("/orders"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "CLINICIAN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as {
      patient_id: string;
      test_code: string;
      test_name: string;
      specimen?: string;
      indication?: string;
    };

    const grant = findValidGrant(body.patient_id, staff, "DIAGNOSTIC_RESULTS");
    if (!grant) return HttpResponse.json({ code: "GRANT_REQUIRED" }, { status: 403 });

    const order = {
      order_id: `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      patient_id: body.patient_id,
      test_code: body.test_code,
      test_name: body.test_name,
      specimen: body.specimen,
      indication: body.indication,
      created_at: new Date().toISOString(),
    };
    getMockState().orders.unshift(order);
    return HttpResponse.json(order, { status: 201 });
  }),

  http.post(api("/intelligence/match"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "CLINICIAN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as {
      order_id: string;
      patient_id: string;
      test_code: string;
      test_name: string;
      indication?: string;
    };

    const grant = findValidGrant(body.patient_id, staff, "DIAGNOSTIC_RESULTS");
    if (!grant) return HttpResponse.json({ code: "GRANT_REQUIRED" }, { status: 403 });

    const match = computeMockMatch(body.patient_id, body.test_code, body.test_name, body.indication);
    recordAudit(staff, "DIAGNOSTIC_MATCH_CHECKED", body.patient_id);
    return HttpResponse.json(match);
  }),

  // ---- Clinician Decisions ----
  http.post(api("/decisions"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "CLINICIAN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const body = (await request.json()) as DecisionInput;
    const idempotencyKey = request.headers.get("Idempotency-Key") ?? `no_key_${body.order_id}`;

    const outcome = processMockDecision(staff, body, idempotencyKey);
    return HttpResponse.json(outcome.body as Record<string, unknown>, { status: outcome.status });
  }),

  // ---- Impact & Audit ----
  http.get(api("/impact"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "CLINICIAN" && staff.role !== "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }
    return HttpResponse.json(computeMockImpact());
  }),

  http.get(api("/audit"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "CLINICIAN" && staff.role !== "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }

    const url = new URL(request.url);
    const action = url.searchParams.get("action")?.trim().toLowerCase();
    const actor = url.searchParams.get("actor")?.trim().toLowerCase();
    const from = url.searchParams.get("from")?.trim();
    const to = url.searchParams.get("to")?.trim();

    let events = [...getMockState().audit];
    if (action) {
      events = events.filter((e) => e.action.toLowerCase().includes(action));
    }
    if (actor) {
      events = events.filter((e) => e.actor_name.toLowerCase().includes(actor));
    }
    if (from) {
      const fromTs = new Date(from).getTime();
      if (!Number.isNaN(fromTs)) {
        events = events.filter((e) => new Date(e.timestamp).getTime() >= fromTs);
      }
    }
    if (to) {
      const toTs = new Date(`${to}T23:59:59.999Z`).getTime();
      if (!Number.isNaN(toTs)) {
        events = events.filter((e) => new Date(e.timestamp).getTime() <= toTs);
      }
    }

    return HttpResponse.json({ events });
  }),

  http.post(api("/demo/reset"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "FACILITY_ADMIN") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }
    resetMockStore();
    return HttpResponse.json({ ok: true });
  }),

  // ---- P1 Document Extraction Preview ----
  http.post(api("/documents/extract"), async ({ request }) => {
    await maybeDelay();
    const staff = getStaffFromToken(request.headers.get("Authorization"));
    if (!staff) return HttpResponse.json({ code: "AUTH_MISSING" }, { status: 401 });
    if (staff.role !== "CLINICIAN" && staff.role !== "LAB_PERSONNEL") {
      return HttpResponse.json({ code: "ROLE_FORBIDDEN" }, { status: 403 });
    }
    const formData = await request.formData();
    const file = formData.get("file");
    const filename = file instanceof File ? file.name : "synthetic_report.pdf";

    return HttpResponse.json({
      document_id: `doc_${Date.now().toString(36)}`,
      filename,
      page_count: 1,
      prompt_injection_detected: filename.toLowerCase().includes("inject"),
      warnings: filename.toLowerCase().includes("inject")
        ? ["Prompt-injection pattern detected and quarantined inside document content."]
        : [],
      fields: [
        {
          field_id: "fld_01",
          test_name: "Fasting Blood Glucose",
          normalized_test_name: "Fasting Blood Glucose (FBG / FBS)",
          test_code: "1558-6",
          value: "96",
          unit: "mg/dL",
          specimen: "serum or plasma",
          date: new Date().toISOString().slice(0, 10),
          page: 1,
          text_span: "Fasting Blood Glucose: 96 mg/dL (Ref: 70-99 mg/dL) | Specimen: serum",
          verification_status: "UNVERIFIED",
          verified_by_human: false,
        },
      ],
    });
  }),
];
