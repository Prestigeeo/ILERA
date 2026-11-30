export type Role =
  | "REGISTRATION_CLERK"
  | "CLINICIAN"
  | "LAB_PERSONNEL"
  | "FACILITY_ADMIN";

export type CardStatus = "ACTIVE" | "REVOKED" | "REISSUED";

export interface CardHistoryEntry {
  card_ref: string;
  status: CardStatus;
  issued_at: string;
  revoked_at?: string | null;
  issuer_facility: string;
}

export interface Patient {
  patient_id: string; // unique health ID, shown in mono
  name: string;
  dob: string; // ISO date YYYY-MM-DD
  sex?: string;
  phone?: string;
  address?: string;
  next_of_kin?: string;
  face_photo_data?: string | null;
  biometric_hash?: string | null;
  biometric_finger?: string | null;
  card_ref: string; // opaque, NOT a token
  card_status: CardStatus;
  issued_at: string;
  issuer_facility?: string;
  card_history?: CardHistoryEntry[];
}

export interface MinimalPatientIdentity {
  patient_id: string;
  name: string;
  age_band: string;
  card_ref: string;
  card_status: CardStatus;
  issuer_facility: string;
  issued_at: string;
}

export interface EmergencySearchCandidate {
  patient_id: string;
  masked_id: string;
  name: string;
  age_band: string;
  issuer_facility: string;
  face_photo_data?: string | null;
}

export interface DuplicateCandidate {
  patient_id: string;
  masked_id: string;
  name: string;
  dob: string;
}

export interface Facility {
  facility_id: string;
  name: string;
  verification_status: "VERIFIED" | "UNVERIFIED";
}

export interface Staff {
  staff_id: string;
  name: string;
  email: string;
  role: Role;
  facility_id: string;
  facility_name: string;
}

export type GrantStatus = "PENDING" | "APPROVED" | "DENIED" | "EXPIRED" | "REVOKED";
export type GrantScope = "DEMOGRAPHICS" | "DIAGNOSTIC_RESULTS"; // ASSUMED, confirm with AY

export interface AccessGrant {
  grant_id: string;
  request_id?: string;
  patient_id: string;
  facility_id: string;
  facility_name?: string;
  actor_id: string;
  actor_name?: string;
  actor_role?: Role;
  scope: GrantScope[];
  purpose: string;
  expires_at: string | null;
  status: GrantStatus;
  server_time?: string;
  simulated_otp?: string; // only present in simulated OTP demo mode
  created_at?: string;
  is_emergency?: boolean;
  emergency_reason?: string | null;
}

export interface DiagnosticResult {
  result_id: string;
  patient_id: string;
  encounter_id?: string;
  source_facility_id?: string;
  recorded_by?: string;
  provenance_ref?: string;
  verification_method?: "STAFF_ATTESTATION_SYNTHETIC" | "UNVERIFIED";
  test_code: string;
  display_name: string;
  date: string;
  value?: string;
  unit?: string;
  report?: string;
  specimen?: string;
  attachment_name?: string | null;
  attachment_mime?: string | null;
  attachment_data?: string | null;
  source: string; // facility name
  verification_status: "VERIFIED" | "UNVERIFIED";
  recorded_at?: string;
}

export type MatchStatus =
  | "POTENTIAL_HISTORICAL_MATCH"
  | "REVIEW_REQUIRED"
  | "UNVERIFIED_RECORD_AVAILABLE"
  | "INSUFFICIENT_CONTEXT"
  | "NO_MATCH_IN_AUTHORIZED_RECORDS"
  | "SERVICE_UNAVAILABLE";

export interface MatchCandidate {
  // ASSUMED shape, confirm with Prestige/AY
  result_id: string;
  normalized_concept: string;
  match_type: "EXACT_CONCEPT" | "ALIAS" | "SEMANTIC";
  similarity_score?: number; // label "Match similarity", never "confidence"
  reasons: string[];
  limitations: string[];
  date: string;
  source: string;
  verification_status: "VERIFIED" | "UNVERIFIED";
  value?: string;
  unit?: string;
  is_older_result?: boolean;
  review_required: true;
}

export interface MatchResponse {
  status: MatchStatus;
  candidates: MatchCandidate[];
  message?: string;
}

export type DecisionOutcome =
  | "REUSED_PRIOR_RESULT"
  | "REPEAT_CLINICALLY_NECESSARY"
  | "DEFERRED"
  | "REJECTED_PRIOR_RESULT";

export interface DecisionInput {
  order_id: string;
  result_id?: string;
  outcome: DecisionOutcome;
  reason?: string;
  otherwise_planned?: boolean;
  repeat_order_performed?: boolean;
  standalone_collection_avoided?: boolean;
}

export interface DecisionRecord {
  decision_id: string;
  order_id: string;
  result_id?: string;
  outcome: DecisionOutcome;
  reason?: string;
  otherwise_planned?: boolean;
  repeat_order_performed?: boolean;
  decided_at: string;
  actor_id: string;
  facility_id: string;
  active?: boolean;
  previous_decision_id?: string;
  standalone_collection_avoided?: boolean;
}

export type EvidenceClass = "Observed" | "Estimated" | "Simulated" | "Unavailable";

export interface ImpactMetric {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  classification: EvidenceClass;
  source?: string;
  methodology_note?: string;
}

export interface RegistrationComparison {
  manual_median_seconds: number;
  card_assisted_median_seconds: number;
  classification: EvidenceClass;
  sample_size: number;
}

export interface DecisionBreakdown {
  reused_prior_result: number;
  repeat_clinically_necessary: number;
  deferred: number;
  rejected_prior_result: number;
}

export interface FacilityOverview {
  enrolled_patients: number;
  total_visits: number;
  verified_lab_results: number;
  emergency_access_count?: number;
}

export interface ImpactResponse {
  metrics: ImpactMetric[];
  confirmed_avoided_tests: number;
  clinically_necessary_repeats: number;
  override_count: number;
  registration_comparison?: RegistrationComparison;
  decision_breakdown?: DecisionBreakdown;
  facility_overview?: FacilityOverview | null;
  updated_at?: string;
}

export interface Encounter {
  encounter_id: string;
  patient_id: string;
  facility_id: string;
  facility_name?: string | null;
  visit_type: string;
  department: string;
  presenting_complaint: string;
  diagnosis?: string | null;
  clinical_notes?: string | null;
  prescriptions?: string[];
  created_at: string;
  registration_duration_seconds?: number;
  registration_mode?: "card_assisted" | "manual_reentry";
}

export interface TestOrder {
  order_id: string;
  patient_id: string;
  encounter_id?: string;
  test_code: string;
  test_name: string;
  specimen?: string;
  indication?: string;
  created_at: string;
}

export interface GroundedSummaryItem {
  category: string;
  statement: string;
  recorded_date?: string;
  verification_status: "VERIFIED" | "UNVERIFIED";
  evidence_refs: string[];
}

export interface PatientSummaryResponse {
  patient_id: string;
  demographics?: {
    name: string;
    dob: string;
    sex?: string;
    phone?: string;
    address?: string;
  };
  results: DiagnosticResult[];
  visits?: Encounter[];
  summary_items?: GroundedSummaryItem[];
  missing_information?: string[];
  conflicting_information?: string[];
}

export interface AuditEvent {
  event_id: string;
  timestamp: string;
  actor_id: string;
  actor_name: string;
  actor_role: Role;
  facility_name: string;
  action: string;
  target_patient_masked: string;
}

export interface PatientPortalGrant {
  grant_id: string;
  patient_id: string;
  facility_id: string;
  facility_name: string;
  actor_id: string;
  actor_name: string;
  actor_role: Role;
  scope: GrantScope[];
  purpose: string;
  status: GrantStatus;
  created_at: string;
  expires_at?: string | null;
  server_time: string;
  approval_code?: string | null;
  is_emergency?: boolean;
  emergency_reason?: string | null;
}

export interface PatientPortalRecords {
  patient: Patient;
  visits: Encounter[];
  results: DiagnosticResult[];
  access_requests: PatientPortalGrant[];
}

export interface ExtractedDocumentField {
  field_id: string;
  test_name: string;
  normalized_test_name?: string | null;
  test_code?: string | null;
  value?: string | null;
  unit?: string | null;
  specimen?: string | null;
  date?: string | null;
  page: number;
  text_span: string;
  verification_status: "UNVERIFIED";
  verified_by_human?: boolean;
}

export interface DocumentExtractionPreview {
  document_id: string;
  filename: string;
  page_count: number;
  prompt_injection_detected: boolean;
  warnings: string[];
  fields: ExtractedDocumentField[];
}
