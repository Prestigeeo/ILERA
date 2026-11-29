import {
  DEMO_ACCOUNTS,
  createSeedAuditEvents,
  createSeedDecisions,
  createSeedEncounters,
  createSeedGrants,
  createSeedPatients,
  createSeedResults,
} from "./fixtures/seed";
import { maskPatientId } from "@/lib/format/ids";
import type {
  AccessGrant,
  AuditEvent,
  DecisionInput,
  DecisionRecord,
  DiagnosticResult,
  Encounter,
  GrantScope,
  ImpactResponse,
  MatchCandidate,
  MatchResponse,
  Patient,
  Staff,
  TestOrder,
} from "@/types/domain";

interface MockDbState {
  currentStaff: Staff | null;
  patients: Patient[];
  results: DiagnosticResult[];
  grants: AccessGrant[];
  encounters: Encounter[];
  orders: TestOrder[];
  decisions: DecisionRecord[];
  decisionByIdempotencyKey: Map<string, DecisionRecord>;
  audit: AuditEvent[];
  manualRegistrationDurations: number[];
  cardRegistrationDurations: number[];
}

function buildInitialState(): MockDbState {
  return {
    currentStaff: null,
    patients: createSeedPatients(),
    results: createSeedResults(),
    grants: createSeedGrants(),
    encounters: createSeedEncounters(),
    orders: [],
    decisions: createSeedDecisions(),
    decisionByIdempotencyKey: new Map(),
    audit: createSeedAuditEvents(),
    manualRegistrationDurations: [245, 210, 260],
    cardRegistrationDurations: [42, 36, 48],
  };
}

let state: MockDbState = buildInitialState();

export function resetMockStore(): void {
  const prevStaff = state.currentStaff;
  state = buildInitialState();
  state.currentStaff = prevStaff;
}

export function clearMockSession(): void {
  state.currentStaff = null;
}

export function getMockState(): MockDbState {
  return state;
}

export function setMockStaff(staff: Staff | null): void {
  state.currentStaff = staff;
}

export function getStaffFromToken(authHeader: string | null): Staff | null {
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith("mock_tok_")) {
      const staffId = token.slice("mock_tok_".length);
      const found = DEMO_ACCOUNTS.find((a) => a.staff_id === staffId);
      if (found) {
        const { password: _p, label: _l, ...staff } = found;
        void _p;
        void _l;
        return staff;
      }
    }
  }
  return state.currentStaff;
}

export function recordAudit(staff: Staff, action: string, patientId: string): void {
  state.audit.unshift({
    event_id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor_id: staff.staff_id,
    actor_name: staff.name,
    actor_role: staff.role,
    facility_name: staff.facility_name,
    action,
    target_patient_masked: maskPatientId(patientId),
  });
}

export function findValidGrant(
  patientId: string,
  staff: Staff,
  requiredScope?: GrantScope
): AccessGrant | null {
  const now = Date.now();
  for (const g of state.grants) {
    if (g.status === "APPROVED" && g.expires_at && new Date(g.expires_at).getTime() <= now) {
      g.status = "EXPIRED";
    }
  }
  const match = state.grants.find(
    (g) =>
      g.patient_id === patientId &&
      g.facility_id === staff.facility_id &&
      g.status === "APPROVED" &&
      (!requiredScope || g.scope.includes(requiredScope))
  );
  return match ?? null;
}

export function computeMockMatch(
  patientId: string,
  testCode: string,
  testName: string,
  indication?: string
): MatchResponse {
  if (testCode === "SIM-UNAVAILABLE" || testName.toLowerCase().includes("unavailable")) {
    return {
      status: "SERVICE_UNAVAILABLE",
      candidates: [],
      message: "Intelligence matching unavailable. Proceed with manual clinical workflow.",
    };
  }

  if (
    testCode === "AMBIGUOUS-BS" ||
    testName.trim().toLowerCase() === "bs" ||
    testName.trim().toLowerCase() === "bilirubin" ||
    testName.trim().toLowerCase() === "creatinine"
  ) {
    return {
      status: "INSUFFICIENT_CONTEXT",
      candidates: [],
      message: "Test name is ambiguous across distinct assays. Specify full assay name and specimen.",
    };
  }

  const patientResults = state.results.filter((r) => r.patient_id === patientId);
  const matching = patientResults.filter((r) => r.test_code === testCode);

  if (matching.length === 0) {
    return {
      status: "NO_MATCH_IN_AUTHORIZED_RECORDS",
      candidates: [],
      message: "No matching prior results found in authorized records. Proceed with clinical order.",
    };
  }

  const candidates: MatchCandidate[] = matching.map((res) => {
    const ageDays = Math.max(0, Math.floor((Date.now() - new Date(res.date).getTime()) / 86_400_000));
    const isAlias = res.display_name.toLowerCase() !== testName.toLowerCase();
    const isOlder = ageDays > 30 || (res.test_code === "51587-4" && ageDays > 3);
    const reasons: string[] = [
      isAlias
        ? `Normalized alias match: "${res.display_name}" and "${testName}" map to LOINC ${res.test_code}.`
        : `Exact LOINC concept match (${res.test_code}).`,
      res.specimen ? `Compatible specimen (${res.specimen}).` : "Recorded specimen matches catalog.",
    ];
    if (res.verification_status === "VERIFIED") {
      reasons.push(`Verified result issued by ${res.source}.`);
    }

    const limitations: string[] = [];
    if (isOlder) {
      limitations.push(`Older result (${ageDays} days ago) — confirm current clinical relevance.`);
    }
    if (!indication || indication.trim().length === 0) {
      limitations.push("No clinical indication provided for this order; confirm symptom context.");
    }
    if (res.verification_status === "UNVERIFIED") {
      limitations.push("Unverified source — confirm with issuing laboratory before clinical use.");
    }
    if (res.test_code === "51587-4") {
      limitations.push("Acute infectious status changes rapidly; prior negative film may not exclude current malaria.");
    }
    if (limitations.length === 0) {
      limitations.push("Historical matching does not establish clinical suitability.");
    }

    return {
      result_id: res.result_id,
      normalized_concept: res.display_name,
      match_type: isAlias ? "ALIAS" : "EXACT_CONCEPT",
      similarity_score: isAlias ? 0.96 : 1.0,
      reasons,
      limitations,
      date: res.date,
      source: res.source,
      verification_status: res.verification_status,
      value: res.value,
      unit: res.unit,
      is_older_result: isOlder,
      review_required: true,
    };
  });

  if (candidates.every((c) => c.verification_status === "UNVERIFIED")) {
    return {
      status: "UNVERIFIED_RECORD_AVAILABLE",
      candidates,
      message: "Only unverified prior records matched. Confirm source before clinical use.",
    };
  }

  const hasAgeOrIndicationCaveat =
    candidates.some((c) => c.is_older_result) ||
    testCode === "1558-6" ||
    testCode === "51587-4";

  if (hasAgeOrIndicationCaveat) {
    return {
      status: "REVIEW_REQUIRED",
      candidates,
      message: "Candidate found with clinical review caveats. Inspect limitations carefully.",
    };
  }

  return {
    status: "POTENTIAL_HISTORICAL_MATCH",
    candidates,
    message: "Verified prior result found in authorized records. Clinician review required.",
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
  }
  return Math.round(sorted[mid] ?? 0);
}

export function computeMockImpact(): ImpactResponse {
  const avoided = state.decisions.filter(
    (d) =>
      d.outcome === "REUSED_PRIOR_RESULT" &&
      d.otherwise_planned === true &&
      d.repeat_order_performed === false
  );
  const necessary = state.decisions.filter((d) => d.outcome === "REPEAT_CLINICALLY_NECESSARY");
  const deferred = state.decisions.filter((d) => d.outcome === "DEFERRED");
  const rejected = state.decisions.filter((d) => d.outcome === "REJECTED_PRIOR_RESULT");

  const avoidedCount = avoided.length;
  // Synthetic Nigerian proxy fee (4,500 NGN per CBC/FBC) & McAlister et al. (2020) 116 g CO2e
  const estimatedSavingsNgn = avoidedCount * 4500;
  const estimatedCo2eGrams = avoidedCount * 116;
  const estimatedConsumables = avoidedCount;

  const manualMed = median(state.manualRegistrationDurations);
  const cardMed = median(state.cardRegistrationDurations);

  return {
    confirmed_avoided_tests: avoidedCount,
    clinically_necessary_repeats: necessary.length,
    override_count: necessary.length + rejected.length,
    registration_comparison: {
      manual_median_seconds: manualMed,
      card_assisted_median_seconds: cardMed,
      classification: "Simulated",
      sample_size: state.cardRegistrationDurations.length,
    },
    decision_breakdown: {
      reused_prior_result: avoidedCount,
      repeat_clinically_necessary: necessary.length,
      deferred: deferred.length,
      rejected_prior_result: rejected.length,
    },
    updated_at: new Date().toISOString(),
    metrics: [
      {
        key: "registration_time",
        label: "Median card-assisted check-in",
        value: cardMed,
        unit: "sec",
        classification: "Simulated",
        source: "Controlled demo check-in timer (manual median: " + manualMed + " s)",
        methodology_note: "Measured from QR scan start to encounter creation in simulated facility workflow.",
      },
      {
        key: "avoided_repeat_tests",
        label: "Confirmed avoided repeat tests",
        value: avoidedCount,
        unit: "tests",
        classification: "Observed",
        source: "Clinician decisions with REUSED_PRIOR_RESULT + otherwise_planned=true + repeat_order_performed=false",
        methodology_note: "Only unique orders explicitly confirmed as otherwise planned are counted.",
      },
      {
        key: "patient_savings_ngn",
        label: "Estimated patient fee savings",
        value: estimatedSavingsNgn,
        unit: "NGN",
        classification: "Estimated",
        source: "Synthetic Nigerian facility proxy fee (4,500 NGN/FBC; not observed billing data)",
        methodology_note: "Proxy price multiplied by confirmed avoided repeat tests. Zero added for clinically necessary repeats.",
      },
      {
        key: "consumables_avoided",
        label: "Phlebotomy consumable sets avoided",
        value: estimatedConsumables,
        unit: "sets",
        classification: "Estimated",
        source: "McAlister et al. (2020) MJA LCA — 1 venipuncture set per avoided standalone draw",
        methodology_note: "Assumes standalone specimen collection was avoided.",
      },
      {
        key: "co2e_avoided",
        label: "Estimated CO2e avoided",
        value: estimatedCo2eGrams,
        unit: "g CO2e",
        classification: "Estimated",
        source: "McAlister et al. (2020) MJA LCA of Full Blood Examination (116 g CO2e, 95% CI 101–135 g)",
        methodology_note: "Gross avoided test estimate; excludes card manufacturing and server infrastructure footprint.",
      },
      {
        key: "waste_mass_grams",
        label: "Direct clinical waste mass avoided",
        value: null,
        unit: "g",
        classification: "Unavailable",
        source: "No verified local per-test waste coefficient",
        methodology_note: "Reported Unavailable rather than fabricating a local waste mass figure.",
      },
      {
        key: "electricity_kwh",
        label: "Incremental analyzer electricity",
        value: null,
        unit: "kWh",
        classification: "Unavailable",
        source: "Analyzer standby base-load continues regardless of single avoided test",
        methodology_note: "Incremental kWh is unmeasured locally and reported Unavailable.",
      },
      {
        key: "capacity_proxy",
        label: "Lab & phlebotomy slots freed (proxy)",
        value: avoidedCount,
        unit: "slots",
        classification: "Simulated",
        source: "1:1 proxy from confirmed avoided repeat specimen draws",
        methodology_note: "Simulated throughput indicator for hackathon evaluation only.",
      },
    ],
  };
}

export function processMockDecision(
  staff: Staff,
  input: DecisionInput,
  idempotencyKey: string
): { status: number; body: unknown } {
  const existingByKey = state.decisionByIdempotencyKey.get(idempotencyKey);
  if (existingByKey) {
    return { status: 200, body: existingByKey };
  }

  const existingForOrder = state.decisions.find((d) => d.order_id === input.order_id);
  if (existingForOrder) {
    return {
      status: 409,
      body: {
        code: "ALREADY_DECIDED",
        message: "A decision has already been recorded for this order.",
        existing_decision: existingForOrder,
      },
    };
  }

  const record: DecisionRecord = {
    decision_id: `dec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    order_id: input.order_id,
    result_id: input.result_id,
    outcome: input.outcome,
    reason: input.reason,
    otherwise_planned: input.otherwise_planned,
    repeat_order_performed: input.repeat_order_performed,
    decided_at: new Date().toISOString(),
    actor_id: staff.staff_id,
    facility_id: staff.facility_id,
  };

  state.decisions.push(record);
  state.decisionByIdempotencyKey.set(idempotencyKey, record);

  const order = state.orders.find((o) => o.order_id === input.order_id);
  recordAudit(staff, `DECISION_${input.outcome}`, order?.patient_id ?? "ILR-0000-0000");

  return { status: 201, body: record };
}
