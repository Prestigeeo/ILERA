import { z } from "zod";
import { apiRequest } from "./client";
import {
  AccessGrantSchema,
  AuditTrailResponseSchema,
  AuthSessionResponseSchema,
  CardIssueResponseSchema,
  DecisionRecordSchema,
  DiagnosticResultSchema,
  DocumentExtractionPreviewSchema,
  EncounterSchema,
  ImpactResponseSchema,
  MatchResponseSchema,
  MinimalPatientIdentitySchema,
  PatientSchema,
  PatientSummaryResponseSchema,
  TestOrderSchema,
} from "./schemas";
import type {
  AccessGrant,
  AuditEvent,
  DecisionInput,
  DecisionRecord,
  DiagnosticResult,
  DocumentExtractionPreview,
  Encounter,
  GrantScope,
  ImpactResponse,
  MatchResponse,
  MinimalPatientIdentity,
  Patient,
  PatientSummaryResponse,
  Staff,
  TestOrder,
} from "@/types/domain";

// ---------------------------------------------------------------------------
// Auth (ASSUMED endpoints — confirm with AY in docs/OPEN_QUESTIONS.md)
// ---------------------------------------------------------------------------

export async function login(payload: {
  email: string;
  password: string;
}): Promise<{ staff: Staff; token?: string }> {
  return apiRequest("/auth/login", {
    method: "POST",
    body: payload,
    schema: AuthSessionResponseSchema,
  });
}

export async function logout(): Promise<void> {
  await apiRequest("/auth/logout", {
    method: "POST",
    schema: z.object({ ok: z.boolean() }).optional(),
  });
}

export async function me(): Promise<{ staff: Staff; token?: string }> {
  return apiRequest("/auth/me", {
    method: "GET",
    schema: AuthSessionResponseSchema,
    retries: 0,
  });
}

// ---------------------------------------------------------------------------
// Patients & Cards (PRD + ASSUMED lookup/revoke/reissue)
// ---------------------------------------------------------------------------

export interface EnrollPatientInput {
  name: string;
  dob: string;
  sex: string;
  phone: string;
  address: string;
  next_of_kin?: string;
  override_duplicate?: boolean;
  duplicate_override_reason?: string;
}

export async function enrollPatient(payload: EnrollPatientInput): Promise<Patient> {
  return apiRequest("/patients", {
    method: "POST",
    body: payload,
    schema: PatientSchema,
  });
}

export async function getPatient(patientId: string): Promise<Patient> {
  return apiRequest(`/patients/${encodeURIComponent(patientId)}`, {
    method: "GET",
    schema: PatientSchema,
  });
}

export async function lookupByCardRef(cardRef: string): Promise<MinimalPatientIdentity> {
  return apiRequest(`/patients/resolve?card_ref=${encodeURIComponent(cardRef)}`, {
    method: "GET",
    schema: MinimalPatientIdentitySchema,
    retries: 0,
  });
}

export async function lookupByHealthId(healthId: string): Promise<MinimalPatientIdentity> {
  return apiRequest(`/patients/resolve?health_id=${encodeURIComponent(healthId)}`, {
    method: "GET",
    schema: MinimalPatientIdentitySchema,
    retries: 0,
  });
}

export async function issueCard(patientId: string) {
  return apiRequest("/cards", {
    method: "POST",
    body: { patient_id: patientId },
    schema: CardIssueResponseSchema,
  });
}

export async function revokeCard(cardRef: string, reason: string) {
  return apiRequest(`/cards/${encodeURIComponent(cardRef)}/revoke`, {
    method: "POST",
    body: { reason },
    schema: CardIssueResponseSchema,
  });
}

export async function reissueCard(cardRef: string) {
  return apiRequest(`/cards/${encodeURIComponent(cardRef)}/reissue`, {
    method: "POST",
    schema: CardIssueResponseSchema,
  });
}

// ---------------------------------------------------------------------------
// Access Requests & Patient Consent Grants (FR-04)
// ---------------------------------------------------------------------------

export async function createAccessRequest(payload: {
  patient_id: string;
  scope: GrantScope[];
  purpose: string;
}): Promise<AccessGrant> {
  return apiRequest("/access-requests", {
    method: "POST",
    body: payload,
    schema: AccessGrantSchema,
  });
}

export async function getAccessRequest(requestId: string): Promise<AccessGrant> {
  return apiRequest(`/access-requests/${encodeURIComponent(requestId)}`, {
    method: "GET",
    schema: AccessGrantSchema,
    retries: 0,
  });
}

export async function getActiveGrant(patientId: string): Promise<AccessGrant | null> {
  return apiRequest(`/patients/${encodeURIComponent(patientId)}/active-grant`, {
    method: "GET",
    schema: AccessGrantSchema.nullable(),
    retries: 0,
  });
}

export async function approveAccessRequest(
  requestId: string,
  payload?: { otp_code?: string; duration_minutes?: number }
): Promise<AccessGrant> {
  return apiRequest(`/access-requests/${encodeURIComponent(requestId)}/approve`, {
    method: "POST",
    body: payload ?? { duration_minutes: 10 },
    schema: AccessGrantSchema,
  });
}

export async function denyAccessRequest(requestId: string): Promise<AccessGrant> {
  return apiRequest(`/access-requests/${encodeURIComponent(requestId)}/deny`, {
    method: "POST",
    schema: AccessGrantSchema,
  });
}

export async function revokeGrant(grantId: string): Promise<AccessGrant> {
  return apiRequest(`/grants/${encodeURIComponent(grantId)}/revoke`, {
    method: "POST",
    schema: AccessGrantSchema,
  });
}

// ---------------------------------------------------------------------------
// Encounters, Lab Results, Clinical Summary (FR-05, FR-06, FR-07)
// ---------------------------------------------------------------------------

export async function createEncounter(payload: {
  patient_id: string;
  visit_type: string;
  department: string;
  presenting_complaint: string;
  registration_duration_seconds?: number;
  registration_mode?: "card_assisted" | "manual_reentry";
}, idempotencyKey?: string): Promise<Encounter> {
  return apiRequest("/encounters", {
    method: "POST",
    body: payload,
    idempotencyKey,
    schema: EncounterSchema,
  });
}

export async function getPatientSummary(patientId: string): Promise<PatientSummaryResponse> {
  return apiRequest(`/patients/${encodeURIComponent(patientId)}/summary`, {
    method: "GET",
    schema: PatientSummaryResponseSchema,
    retries: 0,
  });
}

export async function submitResult(payload: {
  patient_id: string;
  encounter_id: string;
  test_code: string;
  display_name: string;
  date: string;
  value: string;
  unit: string;
  specimen?: string;
  report?: string;
  attested: boolean;
}, idempotencyKey?: string): Promise<DiagnosticResult> {
  return apiRequest("/results", {
    method: "POST",
    body: payload,
    idempotencyKey,
    schema: DiagnosticResultSchema,
  });
}

// ---------------------------------------------------------------------------
// Orders, Diagnostic Matching, Clinician Decisions (FR-08, FR-09)
// ---------------------------------------------------------------------------

export async function createOrder(payload: {
  patient_id: string;
  encounter_id: string;
  test_code: string;
  test_name: string;
  specimen?: string;
  indication?: string;
}, idempotencyKey?: string): Promise<TestOrder> {
  return apiRequest("/orders", {
    method: "POST",
    body: payload,
    schema: TestOrderSchema,
    idempotencyKey,
  });
}

export async function matchDiagnostics(payload: {
  order_id: string;
  patient_id: string;
  test_code: string;
  test_name: string;
  specimen?: string;
  indication?: string;
}): Promise<MatchResponse> {
  return apiRequest("/intelligence/match", {
    method: "POST",
    body: payload,
    schema: MatchResponseSchema,
  });
}

export async function submitDecision(
  payload: DecisionInput,
  idempotencyKey: string
): Promise<DecisionRecord> {
  return apiRequest("/decisions", {
    method: "POST",
    body: payload,
    idempotencyKey,
    schema: DecisionRecordSchema,
  });
}

// ---------------------------------------------------------------------------
// Impact, Audit, Demo Reset, P1 Document Upload (FR-10, FR-11)
// ---------------------------------------------------------------------------

export async function getImpact(): Promise<ImpactResponse> {
  return apiRequest("/impact", {
    method: "GET",
    schema: ImpactResponseSchema,
  });
}

export async function correctDecision(decisionId: string, decision: DecisionInput, reason: string, idempotencyKey: string): Promise<DecisionRecord> {
  return apiRequest(`/decisions/${encodeURIComponent(decisionId)}/correct`, {
    method: "POST", body: { decision, reason }, idempotencyKey, schema: DecisionRecordSchema,
  });
}

export async function reverseDecision(decisionId: string, reason: string, idempotencyKey: string) {
  return apiRequest(`/decisions/${encodeURIComponent(decisionId)}/reverse`, {
    method: "POST", body: { reason }, idempotencyKey,
    schema: z.object({ change_id: z.string(), decision_id: z.string(), reversed: z.literal(true) }),
  });
}

export async function getDecisionHistory(orderId: string) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/decisions`, {
    method: "GET",
    schema: z.object({ decisions: z.array(DecisionRecordSchema), changes: z.array(z.unknown()) }),
  });
}

export async function getAuditPage(filters?: {
  action?: string;
  actor?: string;
  from?: string;
  to?: string;
  cursor?: string;
}) {
  const params = new URLSearchParams();
  if (filters?.action) params.set("action", filters.action);
  if (filters?.actor) params.set("actor", filters.actor);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  if (filters?.cursor) params.set("cursor", filters.cursor);
  const qs = params.toString();
  const res = await apiRequest(`/audit${qs ? `?${qs}` : ""}`, {
    method: "GET",
    schema: AuditTrailResponseSchema,
  });
  return res;
}

export async function getAuditTrail(filters?: Parameters<typeof getAuditPage>[0]): Promise<AuditEvent[]> {
  return (await getAuditPage(filters)).events;
}

export async function resetDemoData(): Promise<{ ok: boolean }> {
  return apiRequest("/demo/reset", {
    method: "POST",
    schema: z.object({ ok: z.boolean() }),
  });
}

export async function extractSyntheticReport(
  patientId: string,
  file: File
): Promise<DocumentExtractionPreview> {
  const form = new FormData();
  form.append("patient_id", patientId);
  form.append("file", file);
  return apiRequest("/documents/extract", {
    method: "POST",
    body: form,
    schema: DocumentExtractionPreviewSchema,
  });
}
