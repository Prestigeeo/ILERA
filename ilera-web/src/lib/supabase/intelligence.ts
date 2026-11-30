import crypto from "crypto";
import type {
  DiagnosticResult,
  DocumentExtractionPreview,
  GroundedSummaryItem,
  MatchCandidate,
  MatchResponse,
  Role,
  Staff,
} from "@/types/domain";
import { getIntelligenceConfig } from "./config";

type IntelligenceRole =
  | "clinician"
  | "lab_staff"
  | "facility_admin"
  | "registration_clerk"
  | "system_service";

function toIntelligenceRole(role: Role): IntelligenceRole {
  switch (role) {
    case "CLINICIAN":
      return "clinician";
    case "LAB_PERSONNEL":
      return "lab_staff";
    case "FACILITY_ADMIN":
      return "facility_admin";
    case "REGISTRATION_CLERK":
      return "registration_clerk";
  }
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/**
 * Signs a short-lived HS256 service-to-service JWT matching
 * src/ilera_intelligence/core/security.py::decode_service_token.
 */
export function mintIntelligenceJwt(params: {
  staff: Staff;
  scope: string[];
  patientRef?: string;
  grantId?: string;
  purpose?: string;
  ttlSeconds?: number;
}): string {
  const cfg = getIntelligenceConfig();
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + (params.ttlSeconds ?? 300);

  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: cfg.jwtIssuer,
      aud: cfg.jwtAudience,
      sub: params.staff.staff_id,
      actor_id: params.staff.staff_id,
      role: toIntelligenceRole(params.staff.role),
      facility_id: params.staff.facility_id,
      patient_ref: params.patientRef ?? null,
      grant_id: params.grantId ?? null,
      scope: params.scope,
      purpose: params.purpose ?? "treatment",
      iat: nowSec,
      exp: expSec,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto.createHmac("sha256", cfg.jwtSecret).update(signingInput).digest()
  );

  return `${signingInput}.${signature}`;
}

interface IntelligenceMatchCandidateRaw {
  record_id: string;
  normalized_test_name: string;
  terminology_code?: string | null;
  source_facility_name: string;
  issued_at: string;
  age_days: number;
  result_value?: string | null;
  result_unit?: string | null;
  verification_status: string;
  matching_method: string;
  matching_score: number;
  reasons: string[];
  limitations: string[];
}

interface IntelligenceMatchResponseRaw {
  status: MatchResponse["status"];
  candidates: IntelligenceMatchCandidateRaw[];
  explanation?: string;
}

function mapMatchType(method: string): MatchCandidate["match_type"] {
  const lower = method.toLowerCase();
  if (lower.includes("exact")) return "EXACT_CONCEPT";
  if (lower.includes("semantic")) return "SEMANTIC";
  return "ALIAS";
}

export async function callIntelligenceMatch(params: {
  staff: Staff;
  grantId: string;
  orderId: string;
  patientId: string;
  testCode: string;
  testName: string;
  specimen?: string;
  indication?: string;
  authorizedResults: DiagnosticResult[];
}): Promise<MatchResponse | null> {
  const cfg = getIntelligenceConfig();
  if (!cfg.baseUrl) return null;

  const token = mintIntelligenceJwt({
    staff: params.staff,
    scope: ["clinical:read", "intelligence:match"],
    patientRef: params.patientId,
    grantId: params.grantId,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

  try {
    const res = await fetch(`${cfg.baseUrl}/api/v1/diagnostics/match`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        request_id: `req_${params.orderId}`,
        patient_ref: params.patientId,
        encounter_ref: params.orderId,
        facility_ref: params.staff.facility_id,
        requested_test: {
          name: params.testName,
          terminology_code: params.testCode,
          specimen: params.specimen ?? null,
          clinical_indication: params.indication ?? null,
        },
        authorized_records: params.authorizedResults.map((r) => ({
          record_id: r.result_id,
          patient_ref: r.patient_id,
          source_facility_id: params.staff.facility_id,
          source_facility_name: r.source,
          test_name: r.display_name,
          terminology_code: r.test_code,
          terminology_system: "LOINC",
          specimen: r.specimen ?? null,
          result_value: r.value ?? null,
          result_unit: r.unit ?? null,
          issued_at: r.recorded_at ?? `${r.date}T00:00:00Z`,
          record_status: "final",
          verification_status: r.verification_status === "VERIFIED" ? "verified" : "unverified",
        })),
      }),
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const raw = (await res.json()) as IntelligenceMatchResponseRaw;

    const candidates: MatchCandidate[] = (raw.candidates ?? []).map((c) => ({
      result_id: c.record_id,
      normalized_concept: c.normalized_test_name,
      match_type: mapMatchType(c.matching_method),
      similarity_score: Math.min(1, Math.max(0, Number(c.matching_score ?? 0.9))),
      reasons: c.reasons ?? [],
      limitations: c.limitations ?? [],
      date: c.issued_at.slice(0, 10),
      source: c.source_facility_name,
      verification_status:
        c.verification_status.toLowerCase() === "verified" ? "VERIFIED" : "UNVERIFIED",
      value: c.result_value ?? undefined,
      unit: c.result_unit ?? undefined,
      is_older_result: c.age_days > 30,
      review_required: true,
    }));

    return {
      status: raw.status,
      candidates,
      message: raw.explanation,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface IntelligenceSummaryRaw {
  items: Array<{
    category: string;
    statement: string;
    recorded_date?: string | null;
    verification_status: string;
    evidence_refs: string[];
  }>;
  missing_information?: string[];
  conflicting_information?: string[];
}

export async function callIntelligenceSummary(params: {
  staff: Staff;
  grantId: string;
  patientId: string;
  results: DiagnosticResult[];
}): Promise<{
  summary_items: GroundedSummaryItem[];
  missing_information: string[];
  conflicting_information: string[];
} | null> {
  const cfg = getIntelligenceConfig();
  if (!cfg.baseUrl) return null;

  const token = mintIntelligenceJwt({
    staff: params.staff,
    scope: ["clinical:read", "summary:read"],
    patientRef: params.patientId,
    grantId: params.grantId,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

  try {
    const res = await fetch(`${cfg.baseUrl}/api/v1/patients/summary`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        request_id: `sum_${Date.now().toString(36)}`,
        patient_ref: params.patientId,
        include_narrative: false,
        records: params.results.map((r) => ({
          record_id: r.result_id,
          patient_ref: r.patient_id,
          category: "diagnostic_result",
          summary_text: `${r.display_name}: ${r.value ?? "Value not recorded"}${r.unit ? ` ${r.unit}` : ""}`,
          recorded_date: r.date,
          facility_name: r.source,
          verification_status: r.verification_status === "VERIFIED" ? "verified" : "unverified",
        })),
      }),
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const raw = (await res.json()) as IntelligenceSummaryRaw;
    return {
      summary_items: (raw.items ?? []).map((item) => ({
        category: item.category,
        statement: item.statement,
        recorded_date: item.recorded_date ?? undefined,
        verification_status:
          item.verification_status.toLowerCase() === "verified" ? "VERIFIED" : "UNVERIFIED",
        evidence_refs: item.evidence_refs,
      })),
      missing_information: raw.missing_information ?? [],
      conflicting_information: raw.conflicting_information ?? [],
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface IntelligenceExtractionRaw {
  document_id: string;
  page_count: number;
  prompt_injection_detected: boolean;
  security_warnings: string[];
  observations: Array<{
    test_name: string;
    normalized_test_name?: string | null;
    terminology_code?: string | null;
    result_value?: string | null;
    result_unit?: string | null;
    specimen?: string | null;
    sample_collection_date?: string | null;
    report_issue_date?: string | null;
    evidence: {
      page: number;
      text_span: string;
    };
  }>;
}

export async function callIntelligenceDocumentExtract(params: {
  staff: Staff;
  grantId: string;
  patientId: string;
  documentId: string;
  file: File;
}): Promise<DocumentExtractionPreview | null> {
  const cfg = getIntelligenceConfig();
  if (!cfg.baseUrl) return null;

  const token = mintIntelligenceJwt({
    staff: params.staff,
    scope: ["documents:extract"],
    patientRef: params.patientId,
    grantId: params.grantId,
  });

  const form = new FormData();
  form.append("patient_ref", params.patientId);
  form.append("document_id", params.documentId);
  form.append("file", params.file);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs * 2);

  try {
    const res = await fetch(`${cfg.baseUrl}/api/v1/documents/extract`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const raw = (await res.json()) as IntelligenceExtractionRaw;

    return {
      document_id: raw.document_id,
      filename: params.file.name,
      page_count: Math.max(1, raw.page_count || 1),
      prompt_injection_detected: Boolean(raw.prompt_injection_detected),
      warnings: raw.security_warnings ?? [],
      fields: (raw.observations ?? []).map((obs, idx) => ({
        field_id: `fld_${String(idx + 1).padStart(2, "0")}`,
        test_name: obs.test_name,
        normalized_test_name: obs.normalized_test_name ?? null,
        test_code: obs.terminology_code ?? null,
        value: obs.result_value ?? null,
        unit: obs.result_unit ?? null,
        specimen: obs.specimen ?? null,
        date: obs.sample_collection_date ?? obs.report_issue_date ?? null,
        page: Math.max(1, obs.evidence?.page ?? 1),
        text_span: obs.evidence?.text_span || obs.test_name,
        verification_status: "UNVERIFIED" as const,
        verified_by_human: false,
      })),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkIntelligenceHealth(): Promise<"ok" | "unreachable" | "disabled"> {
  const cfg = getIntelligenceConfig();
  if (!cfg.baseUrl) return "disabled";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`${cfg.baseUrl}/health/live`, { signal: controller.signal });
    return res.ok ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  } finally {
    clearTimeout(timer);
  }
}
