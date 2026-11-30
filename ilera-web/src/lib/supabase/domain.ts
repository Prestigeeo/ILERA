import type { SupabaseClient } from "@supabase/supabase-js";
import { maskPatientId } from "@/lib/format/ids";
import {
  DEMO_ACCOUNTS,
  DEMO_FACILITIES,
  createSeedAuditEvents,
  createSeedPatients,
  createSeedResults,
} from "@/lib/mocks/fixtures/seed";
import type {
  AccessGrant,
  CardHistoryEntry,
  DecisionRecord,
  DiagnosticResult,
  GrantScope,
  ImpactResponse,
  MatchCandidate,
  MatchResponse,
  Patient,
  Staff,
} from "@/types/domain";

export interface PatientDbRow {
  patient_id: string;
  name: string;
  dob: string;
  sex: string | null;
  phone: string | null;
  address: string | null;
  next_of_kin: string | null;
  card_ref: string;
  card_status: Patient["card_status"];
  issued_at: string;
  issuer_facility: string | null;
}

export interface CardHistoryDbRow {
  card_ref: string;
  status: CardHistoryEntry["status"];
  issued_at: string;
  revoked_at: string | null;
  issuer_facility: string;
}

export interface AccessGrantDbRow {
  grant_id: string;
  request_id: string;
  patient_id: string;
  facility_id: string;
  facility_name: string;
  actor_id: string;
  actor_name: string;
  actor_role: Staff["role"];
  scope: GrantScope[];
  purpose: string;
  expires_at: string | null;
  status: AccessGrant["status"];
  simulated_otp: string | null;
  created_at: string;
}

export interface DiagnosticResultDbRow {
  result_id: string;
  patient_id: string;
  test_code: string;
  display_name: string;
  date: string;
  value: string | null;
  unit: string | null;
  specimen: string | null;
  report: string | null;
  source: string;
  verification_status: DiagnosticResult["verification_status"];
  recorded_at: string;
}

export interface DecisionDbRow {
  decision_id: string;
  order_id: string;
  result_id: string | null;
  outcome: DecisionRecord["outcome"];
  reason: string | null;
  otherwise_planned: boolean | null;
  repeat_order_performed: boolean | null;
  decided_at: string;
  actor_id: string;
  facility_id: string;
}

export function mapPatientRow(
  row: PatientDbRow,
  history: CardHistoryDbRow[] = []
): Patient {
  return {
    patient_id: row.patient_id,
    name: row.name,
    dob: row.dob,
    sex: row.sex ?? undefined,
    phone: row.phone ?? undefined,
    address: row.address ?? undefined,
    next_of_kin: row.next_of_kin ?? undefined,
    card_ref: row.card_ref,
    card_status: row.card_status,
    issued_at: row.issued_at,
    issuer_facility: row.issuer_facility ?? undefined,
    card_history: history.map((h) => ({
      card_ref: h.card_ref,
      status: h.status,
      issued_at: h.issued_at,
      revoked_at: h.revoked_at,
      issuer_facility: h.issuer_facility,
    })),
  };
}

export function mapGrantRow(row: AccessGrantDbRow): AccessGrant {
  return {
    grant_id: row.grant_id,
    request_id: row.request_id,
    patient_id: row.patient_id,
    facility_id: row.facility_id,
    facility_name: row.facility_name,
    actor_id: row.actor_id,
    actor_name: row.actor_name,
    actor_role: row.actor_role,
    scope: row.scope,
    purpose: row.purpose,
    expires_at: row.expires_at,
    status: row.status,
    server_time: new Date().toISOString(),
    simulated_otp: row.simulated_otp ?? undefined,
    created_at: row.created_at,
  };
}

export function mapResultRow(row: DiagnosticResultDbRow): DiagnosticResult {
  return {
    result_id: row.result_id,
    patient_id: row.patient_id,
    test_code: row.test_code,
    display_name: row.display_name,
    date: row.date,
    value: row.value ?? undefined,
    unit: row.unit ?? undefined,
    specimen: row.specimen ?? undefined,
    report: row.report ?? undefined,
    source: row.source,
    verification_status: row.verification_status,
    recorded_at: row.recorded_at,
  };
}

export function mapDecisionRow(row: DecisionDbRow): DecisionRecord {
  return {
    decision_id: row.decision_id,
    order_id: row.order_id,
    result_id: row.result_id ?? undefined,
    outcome: row.outcome,
    reason: row.reason ?? undefined,
    otherwise_planned: row.otherwise_planned ?? undefined,
    repeat_order_performed: row.repeat_order_performed ?? undefined,
    decided_at: row.decided_at,
    actor_id: row.actor_id,
    facility_id: row.facility_id,
  };
}

export async function recordAuditEvent(
  admin: SupabaseClient,
  staff: Pick<Staff, "staff_id" | "name" | "role" | "facility_name">,
  action: string,
  patientId: string
): Promise<void> {
  const eventId = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  await admin.from("audit_events").insert({
    event_id: eventId,
    timestamp: new Date().toISOString(),
    actor_id: staff.staff_id,
    actor_name: staff.name,
    actor_role: staff.role,
    facility_name: staff.facility_name,
    action,
    target_patient_masked: maskPatientId(patientId),
  });
}

/**
 * Finds an active, non-expired APPROVED consent grant for the staff member's facility.
 * Automatically transitions expired APPROVED grants to EXPIRED in Postgres.
 */
export async function findValidGrantDb(
  admin: SupabaseClient,
  patientId: string,
  staff: Staff,
  requiredScope?: GrantScope
): Promise<AccessGrant | null> {
  const { data: rows } = await admin
    .from("access_grants")
    .select("*")
    .eq("patient_id", patientId)
    .eq("facility_id", staff.facility_id)
    .eq("status", "APPROVED")
    .order("created_at", { ascending: false })
    .returns<AccessGrantDbRow[]>();

  if (!rows || rows.length === 0) return null;

  const nowMs = Date.now();
  const expiredIds: string[] = [];
  let validRow: AccessGrantDbRow | null = null;

  for (const row of rows) {
    if (row.expires_at && new Date(row.expires_at).getTime() <= nowMs) {
      expiredIds.push(row.grant_id);
      continue;
    }
    if (!validRow && (!requiredScope || row.scope.includes(requiredScope))) {
      validRow = row;
    }
  }

  if (expiredIds.length > 0) {
    await admin
      .from("access_grants")
      .update({ status: "EXPIRED" })
      .in("grant_id", expiredIds);
  }

  return validRow ? mapGrantRow(validRow) : null;
}

/**
 * Deterministic historical diagnostic matcher used when the optional Python
 * Intelligence Service is not configured or unreachable.
 */
export function computeDeterministicMatch(
  patientResults: DiagnosticResult[],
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

  const trimmedLower = testName.trim().toLowerCase();
  if (
    testCode === "AMBIGUOUS-BS" ||
    trimmedLower === "bs" ||
    trimmedLower === "bilirubin" ||
    trimmedLower === "creatinine"
  ) {
    return {
      status: "INSUFFICIENT_CONTEXT",
      candidates: [],
      message:
        "Test name is ambiguous across distinct assays. Specify full assay name and specimen.",
    };
  }

  const matching = patientResults.filter((r) => r.test_code === testCode);

  if (matching.length === 0) {
    return {
      status: "NO_MATCH_IN_AUTHORIZED_RECORDS",
      candidates: [],
      message:
        "No matching prior results found in authorized records. Proceed with clinical order.",
    };
  }

  const candidates: MatchCandidate[] = matching.map((res) => {
    const ageDays = Math.max(
      0,
      Math.floor((Date.now() - new Date(res.date).getTime()) / 86_400_000)
    );
    const isAlias = res.display_name.toLowerCase() !== testName.toLowerCase();
    const isOlder = ageDays > 30 || (res.test_code === "51587-4" && ageDays > 3);
    const reasons: string[] = [
      isAlias
        ? `Normalized alias match: "${res.display_name}" and "${testName}" map to LOINC ${res.test_code}.`
        : `Exact LOINC concept match (${res.test_code}).`,
      res.specimen
        ? `Compatible specimen (${res.specimen}).`
        : "Recorded specimen matches catalog.",
    ];
    if (res.verification_status === "VERIFIED") {
      reasons.push(`Verified result issued by ${res.source}.`);
    }

    const limitations: string[] = [];
    if (isOlder) {
      limitations.push(`Older result (${ageDays} days ago) — confirm current clinical relevance.`);
    }
    if (!indication || indication.trim().length === 0) {
      limitations.push(
        "No clinical indication provided for this order; confirm symptom context."
      );
    }
    if (res.verification_status === "UNVERIFIED") {
      limitations.push(
        "Unverified source — confirm with issuing laboratory before clinical use."
      );
    }
    if (res.test_code === "51587-4") {
      limitations.push(
        "Acute infectious status changes rapidly; prior negative film may not exclude current malaria."
      );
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
      message:
        "Candidate found with clinical review caveats. Inspect limitations carefully.",
    };
  }

  return {
    status: "POTENTIAL_HISTORICAL_MATCH",
    candidates,
    message: "Verified prior result found in authorized records. Clinician review required.",
  };
}

interface ImpactCoefficient {
  proxyPriceNgn: number;
  co2eGrams: number | null;
}

const IMPACT_COEFFICIENTS_BY_LOINC: Record<string, ImpactCoefficient> = {
  "58410-2": { proxyPriceNgn: 4500, co2eGrams: 116 },
  "24326-1": { proxyPriceNgn: 8000, co2eGrams: 99 },
  "5902-2": { proxyPriceNgn: 6500, co2eGrams: 82 },
  "1558-6": { proxyPriceNgn: 2500, co2eGrams: 116 },
  "2345-7": { proxyPriceNgn: 2000, co2eGrams: 116 },
  "4548-4": { proxyPriceNgn: 9500, co2eGrams: 116 },
  "2160-0": { proxyPriceNgn: 3500, co2eGrams: 116 },
  "2161-8": { proxyPriceNgn: 3500, co2eGrams: 116 },
  "1975-2": { proxyPriceNgn: 3500, co2eGrams: 116 },
  "1968-7": { proxyPriceNgn: 3500, co2eGrams: 116 },
  "51587-4": { proxyPriceNgn: 2000, co2eGrams: 116 },
  "5196-1": { proxyPriceNgn: 3000, co2eGrams: 116 },
  "24331-1": { proxyPriceNgn: 10000, co2eGrams: 116 },
  "24356-8": { proxyPriceNgn: 2500, co2eGrams: 116 },
  "4544-3": { proxyPriceNgn: 1500, co2eGrams: 116 },
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
  }
  return Math.round(sorted[mid] ?? 0);
}

interface DecisionWithOrderRow extends DecisionDbRow {
  test_orders: { test_code: string } | Array<{ test_code: string }> | null;
}

export async function computeImpactFromDb(
  admin: SupabaseClient
): Promise<ImpactResponse> {
  const [{ data: decisions }, { data: benchmarks }] = await Promise.all([
    admin
      .from("clinician_decisions")
      .select(
        "decision_id, order_id, result_id, outcome, reason, otherwise_planned, repeat_order_performed, decided_at, actor_id, facility_id, test_orders(test_code)"
      )
      .returns<DecisionWithOrderRow[]>(),
    admin
      .from("registration_benchmarks")
      .select("mode, duration_seconds")
      .returns<Array<{ mode: "manual_reentry" | "card_assisted"; duration_seconds: number }>>(),
  ]);

  const allDecisions = decisions ?? [];
  const avoided = allDecisions.filter(
    (d) =>
      d.outcome === "REUSED_PRIOR_RESULT" &&
      d.otherwise_planned === true &&
      d.repeat_order_performed === false
  );
  const necessary = allDecisions.filter(
    (d) => d.outcome === "REPEAT_CLINICALLY_NECESSARY"
  );
  const deferred = allDecisions.filter((d) => d.outcome === "DEFERRED");
  const rejected = allDecisions.filter((d) => d.outcome === "REJECTED_PRIOR_RESULT");

  const avoidedCount = avoided.length;
  let estimatedSavingsNgn = 0;
  let estimatedCo2eGrams = 0;

  for (const dec of avoided) {
    const orderInfo = Array.isArray(dec.test_orders) ? dec.test_orders[0] : dec.test_orders;
    const coeff =
      (orderInfo?.test_code ? IMPACT_COEFFICIENTS_BY_LOINC[orderInfo.test_code] : undefined) ?? {
        proxyPriceNgn: 4500,
        co2eGrams: 116,
      };
    estimatedSavingsNgn += coeff.proxyPriceNgn;
    estimatedCo2eGrams += coeff.co2eGrams ?? 116;
  }

  const manualDurations = (benchmarks ?? [])
    .filter((b) => b.mode === "manual_reentry")
    .map((b) => b.duration_seconds);
  const cardDurations = (benchmarks ?? [])
    .filter((b) => b.mode === "card_assisted")
    .map((b) => b.duration_seconds);

  const manualMed = median(manualDurations.length > 0 ? manualDurations : [245, 210, 260]);
  const cardMed = median(cardDurations.length > 0 ? cardDurations : [42, 36, 48]);

  return {
    confirmed_avoided_tests: avoidedCount,
    clinically_necessary_repeats: necessary.length,
    override_count: necessary.length + rejected.length,
    registration_comparison: {
      manual_median_seconds: manualMed,
      card_assisted_median_seconds: cardMed,
      classification: "Simulated",
      sample_size: cardDurations.length || 3,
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
        source: `Controlled demo check-in timer (manual median: ${manualMed} s)`,
        methodology_note:
          "Measured from QR scan start to encounter creation in simulated facility workflow.",
      },
      {
        key: "avoided_repeat_tests",
        label: "Confirmed avoided repeat tests",
        value: avoidedCount,
        unit: "tests",
        classification: "Observed",
        source:
          "Clinician decisions with REUSED_PRIOR_RESULT + otherwise_planned=true + repeat_order_performed=false",
        methodology_note:
          "Only unique orders explicitly confirmed as otherwise planned are counted.",
      },
      {
        key: "patient_savings_ngn",
        label: "Estimated patient fee savings",
        value: estimatedSavingsNgn,
        unit: "NGN",
        classification: "Estimated",
        source:
          "Synthetic Nigerian facility proxy fees (4,500 NGN/FBC; not observed billing data)",
        methodology_note:
          "Proxy price multiplied by confirmed avoided repeat tests. Zero added for clinically necessary repeats.",
      },
      {
        key: "consumables_avoided",
        label: "Phlebotomy consumable sets avoided",
        value: avoidedCount,
        unit: "sets",
        classification: "Estimated",
        source:
          "McAlister et al. (2020) MJA LCA — 1 venipuncture set per avoided standalone draw",
        methodology_note: "Assumes standalone specimen collection was avoided.",
      },
      {
        key: "co2e_avoided",
        label: "Estimated CO2e avoided",
        value: estimatedCo2eGrams,
        unit: "g CO2e",
        classification: "Estimated",
        source:
          "McAlister et al. (2020) MJA LCA of Full Blood Examination (116 g CO2e, 95% CI 101–135 g)",
        methodology_note:
          "Gross avoided test estimate; excludes card manufacturing and server infrastructure footprint.",
      },
      {
        key: "waste_mass_grams",
        label: "Direct clinical waste mass avoided",
        value: null,
        unit: "g",
        classification: "Unavailable",
        source: "No verified local per-test waste coefficient",
        methodology_note:
          "Reported Unavailable rather than fabricating a local waste mass figure.",
      },
      {
        key: "electricity_kwh",
        label: "Incremental analyzer electricity",
        value: null,
        unit: "kWh",
        classification: "Unavailable",
        source:
          "Analyzer standby base-load continues regardless of single avoided test",
        methodology_note: "Incremental kWh is unmeasured locally and reported Unavailable.",
      },
      {
        key: "capacity_proxy",
        label: "Lab & phlebotomy slots freed (proxy)",
        value: avoidedCount,
        unit: "slots",
        classification: "Simulated",
        source: "1:1 proxy from confirmed avoided repeat specimen draws",
        methodology_note:
          "Simulated throughput indicator for hackathon evaluation only.",
      },
    ],
  };
}

/**
 * Resets synthetic demo data in Supabase back to the clean initial hackathon state
 * while preserving staff Auth accounts and staff_profiles links.
 */
export async function resetDemoDataInDb(admin: SupabaseClient): Promise<void> {
  // Delete transactional clinical records in dependency order
  await admin.from("clinician_decisions").delete().neq("decision_id", "");
  await admin.from("test_orders").delete().neq("order_id", "");
  await admin.from("document_extractions").delete().neq("document_id", "");
  await admin.from("diagnostic_results").delete().neq("result_id", "");
  await admin.from("encounters").delete().neq("encounter_id", "");
  await admin.from("access_grants").delete().neq("grant_id", "");
  await admin.from("card_history").delete().neq("card_ref", "");
  await admin.from("patients").delete().neq("patient_id", "");
  await admin.from("audit_events").delete().neq("event_id", "");
  await admin.from("registration_benchmarks").delete().gte("duration_seconds", 0);

  // Upsert demo facilities & staff profiles (keep existing auth_user_id intact)
  await admin.from("facilities").upsert(
    DEMO_FACILITIES.map((f) => ({
      facility_id: f.facility_id,
      name: f.name,
      verification_status: f.verification_status,
    })),
    { onConflict: "facility_id" }
  );

  for (const acct of DEMO_ACCOUNTS) {
    await admin.from("staff_profiles").upsert(
      {
        staff_id: acct.staff_id,
        name: acct.name,
        email: acct.email,
        role: acct.role,
        facility_id: acct.facility_id,
      },
      { onConflict: "staff_id" }
    );
  }

  // Re-seed synthetic patients & card history
  const seedPatients = createSeedPatients();
  await admin.from("patients").insert(
    seedPatients.map((p) => ({
      patient_id: p.patient_id,
      name: p.name,
      dob: p.dob,
      sex: p.sex ?? null,
      phone: p.phone ?? null,
      address: p.address ?? null,
      next_of_kin: p.next_of_kin ?? null,
      card_ref: p.card_ref,
      card_status: p.card_status,
      issued_at: p.issued_at,
      issuer_facility: p.issuer_facility ?? null,
    }))
  );

  const historyRows = seedPatients.flatMap((p) =>
    (p.card_history ?? []).map((h) => ({
      patient_id: p.patient_id,
      card_ref: h.card_ref,
      status: h.status,
      issued_at: h.issued_at,
      revoked_at: h.revoked_at ?? null,
      issuer_facility: h.issuer_facility,
    }))
  );
  if (historyRows.length > 0) {
    await admin.from("card_history").insert(historyRows);
  }

  // Re-seed synthetic diagnostic results
  const seedResults = createSeedResults();
  await admin.from("diagnostic_results").insert(
    seedResults.map((r) => ({
      result_id: r.result_id,
      patient_id: r.patient_id,
      test_code: r.test_code,
      display_name: r.display_name,
      date: r.date,
      value: r.value ?? null,
      unit: r.unit ?? null,
      specimen: r.specimen ?? null,
      report: r.report ?? null,
      source: r.source,
      facility_id: r.verification_status === "VERIFIED" ? "fac_hospital_a" : null,
      verification_status: r.verification_status,
      recorded_at: r.recorded_at ?? new Date().toISOString(),
      recorded_by: r.verification_status === "VERIFIED" ? "stf_lab_a" : null,
    }))
  );

  // Re-seed synthetic audit events
  const seedAudit = createSeedAuditEvents();
  await admin.from("audit_events").insert(seedAudit);

  // Re-seed simulated check-in baseline timings
  await admin.from("registration_benchmarks").insert([
    { mode: "manual_reentry", duration_seconds: 245, is_synthetic_baseline: true },
    { mode: "manual_reentry", duration_seconds: 210, is_synthetic_baseline: true },
    { mode: "manual_reentry", duration_seconds: 260, is_synthetic_baseline: true },
    { mode: "card_assisted", duration_seconds: 42, is_synthetic_baseline: true },
    { mode: "card_assisted", duration_seconds: 36, is_synthetic_baseline: true },
    { mode: "card_assisted", duration_seconds: 48, is_synthetic_baseline: true },
  ]);
}
