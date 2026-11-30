import { z } from "zod";

export const RoleSchema = z.enum([
  "REGISTRATION_CLERK",
  "CLINICIAN",
  "LAB_PERSONNEL",
  "FACILITY_ADMIN",
]);

export const CardStatusSchema = z.enum(["ACTIVE", "REVOKED", "REISSUED"]);

export const CardHistoryEntrySchema = z.object({
  card_ref: z.string().min(1),
  status: CardStatusSchema,
  issued_at: z.string().min(1),
  revoked_at: z.string().nullable().optional(),
  issuer_facility: z.string().min(1),
});

export const PatientSchema = z.object({
  patient_id: z.string().min(1),
  name: z.string().min(1),
  dob: z.string().min(1),
  sex: z.string().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  next_of_kin: z.string().optional(),
  face_photo_data: z.string().nullable().optional(),
  biometric_hash: z.string().nullable().optional(),
  biometric_finger: z.string().nullable().optional(),
  card_ref: z.string(),
  card_status: CardStatusSchema,
  issued_at: z.string().min(1),
  issuer_facility: z.string().optional(),
  card_history: z.array(CardHistoryEntrySchema).optional(),
});

export const MinimalPatientIdentitySchema = z.object({
  patient_id: z.string().min(1),
  name: z.string().min(1),
  age_band: z.string().min(1),
  card_ref: z.string().min(1),
  card_status: CardStatusSchema,
  issuer_facility: z.string().min(1),
  issued_at: z.string().min(1),
});

export const EmergencySearchCandidateSchema = z.object({
  patient_id: z.string().min(1),
  masked_id: z.string().min(1),
  name: z.string().min(1),
  age_band: z.string().min(1),
  issuer_facility: z.string().min(1),
  face_photo_data: z.string().nullable().optional(),
});

export const DuplicateCandidateSchema = z.object({
  patient_id: z.string().min(1),
  masked_id: z.string().min(1),
  name: z.string().min(1),
  dob: z.string().min(1),
});

export const FacilitySchema = z.object({
  facility_id: z.string().min(1),
  name: z.string().min(1),
  verification_status: z.enum(["VERIFIED", "UNVERIFIED"]),
});

export const StaffSchema = z.object({
  staff_id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  role: RoleSchema,
  facility_id: z.string().min(1),
  facility_name: z.string().min(1),
});

export const AuthSessionResponseSchema = z.object({
  staff: StaffSchema,
  token: z.string().min(1).optional(),
});

export const GrantStatusSchema = z.enum([
  "PENDING",
  "APPROVED",
  "DENIED",
  "EXPIRED",
  "REVOKED",
]);

export const GrantScopeSchema = z.enum(["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"]);

export const AccessGrantSchema = z.object({
  grant_id: z.string().min(1),
  request_id: z.string().optional(),
  patient_id: z.string().min(1),
  facility_id: z.string().min(1),
  facility_name: z.string().optional(),
  actor_id: z.string().min(1),
  actor_name: z.string().optional(),
  actor_role: RoleSchema.optional(),
  scope: z.array(GrantScopeSchema),
  purpose: z.string().min(1),
  expires_at: z.string().nullable(),
  status: GrantStatusSchema,
  server_time: z.string().optional(),
  simulated_otp: z.string().optional(),
  created_at: z.string().optional(),
  is_emergency: z.boolean().optional(),
  emergency_reason: z.string().nullable().optional(),
});

export const DiagnosticResultSchema = z.object({
  result_id: z.string().min(1),
  patient_id: z.string().min(1),
  encounter_id: z.string().optional(),
  source_facility_id: z.string().optional(),
  recorded_by: z.string().optional(),
  provenance_ref: z.string().optional(),
  verification_method: z.enum(["STAFF_ATTESTATION_SYNTHETIC", "UNVERIFIED"]).optional(),
  test_code: z.string().min(1),
  display_name: z.string().min(1),
  date: z.string().min(1),
  value: z.string().optional(),
  unit: z.string().optional(),
  report: z.string().optional(),
  specimen: z.string().optional(),
  attachment_name: z.string().nullable().optional(),
  attachment_mime: z.string().nullable().optional(),
  attachment_data: z.string().nullable().optional(),
  source: z.string().min(1),
  verification_status: z.enum(["VERIFIED", "UNVERIFIED"]),
  recorded_at: z.string().optional(),
});

export const MatchStatusSchema = z.enum([
  "POTENTIAL_HISTORICAL_MATCH",
  "REVIEW_REQUIRED",
  "UNVERIFIED_RECORD_AVAILABLE",
  "INSUFFICIENT_CONTEXT",
  "NO_MATCH_IN_AUTHORIZED_RECORDS",
  "SERVICE_UNAVAILABLE",
]);

export const MatchCandidateSchema = z.object({
  result_id: z.string().min(1),
  normalized_concept: z.string().min(1),
  match_type: z.enum(["EXACT_CONCEPT", "ALIAS", "SEMANTIC"]),
  similarity_score: z.number().min(0).max(1).optional(),
  reasons: z.array(z.string()),
  limitations: z.array(z.string()),
  date: z.string().min(1),
  source: z.string().min(1),
  verification_status: z.enum(["VERIFIED", "UNVERIFIED"]),
  value: z.string().optional(),
  unit: z.string().optional(),
  is_older_result: z.boolean().optional(),
  review_required: z.literal(true),
});

export const MatchResponseSchema = z.object({
  status: MatchStatusSchema,
  candidates: z.array(MatchCandidateSchema),
  message: z.string().optional(),
});

export const DecisionOutcomeSchema = z.enum([
  "REUSED_PRIOR_RESULT",
  "REPEAT_CLINICALLY_NECESSARY",
  "DEFERRED",
  "REJECTED_PRIOR_RESULT",
]);

export const DecisionRecordSchema = z.object({
  decision_id: z.string().min(1),
  order_id: z.string().min(1),
  result_id: z.string().optional(),
  outcome: DecisionOutcomeSchema,
  reason: z.string().optional(),
  otherwise_planned: z.boolean().optional(),
  repeat_order_performed: z.boolean().optional(),
  decided_at: z.string().min(1),
  actor_id: z.string().min(1),
  facility_id: z.string().min(1),
  active: z.boolean().optional(),
  previous_decision_id: z.string().optional(),
  standalone_collection_avoided: z.boolean().optional(),
});

export const EvidenceClassSchema = z.enum([
  "Observed",
  "Estimated",
  "Simulated",
  "Unavailable",
]);

export const ImpactMetricSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.number().nullable(),
  unit: z.string(),
  classification: EvidenceClassSchema,
  source: z.string().optional(),
  methodology_note: z.string().optional(),
});

export const RegistrationComparisonSchema = z.object({
  manual_median_seconds: z.number().nonnegative(),
  card_assisted_median_seconds: z.number().nonnegative(),
  classification: EvidenceClassSchema,
  sample_size: z.number().int().nonnegative(),
});

export const DecisionBreakdownSchema = z.object({
  reused_prior_result: z.number().int().nonnegative(),
  repeat_clinically_necessary: z.number().int().nonnegative(),
  deferred: z.number().int().nonnegative(),
  rejected_prior_result: z.number().int().nonnegative(),
});

export const FacilityOverviewSchema = z.object({
  enrolled_patients: z.number().int().nonnegative(),
  total_visits: z.number().int().nonnegative(),
  verified_lab_results: z.number().int().nonnegative(),
  emergency_access_count: z.number().int().nonnegative().optional(),
});

export const ImpactResponseSchema = z.object({
  metrics: z.array(ImpactMetricSchema),
  confirmed_avoided_tests: z.number().int().nonnegative(),
  clinically_necessary_repeats: z.number().int().nonnegative(),
  override_count: z.number().int().nonnegative(),
  registration_comparison: RegistrationComparisonSchema.optional(),
  decision_breakdown: DecisionBreakdownSchema.optional(),
  facility_overview: FacilityOverviewSchema.nullable().optional(),
  updated_at: z.string().optional(),
});

export const EncounterSchema = z.object({
  encounter_id: z.string().min(1),
  patient_id: z.string().min(1),
  facility_id: z.string().min(1),
  facility_name: z.string().nullable().optional(),
  visit_type: z.string().min(1),
  department: z.string().min(1),
  presenting_complaint: z.string().min(1),
  diagnosis: z.string().nullable().optional(),
  clinical_notes: z.string().nullable().optional(),
  prescriptions: z.array(z.string()).optional(),
  created_at: z.string().min(1),
  registration_duration_seconds: z.number().nonnegative().optional(),
  registration_mode: z.enum(["card_assisted", "manual_reentry"]).optional(),
});

export const TestOrderSchema = z.object({
  order_id: z.string().min(1),
  patient_id: z.string().min(1),
  encounter_id: z.string().optional(),
  test_code: z.string().min(1),
  test_name: z.string().min(1),
  specimen: z.string().optional(),
  indication: z.string().optional(),
  created_at: z.string().min(1),
});

export const GroundedSummaryItemSchema = z.object({
  category: z.string().min(1),
  statement: z.string().min(1),
  recorded_date: z.string().optional(),
  verification_status: z.enum(["VERIFIED", "UNVERIFIED"]),
  evidence_refs: z.array(z.string().min(1)).min(1),
});

export const PatientSummaryResponseSchema = z.object({
  patient_id: z.string().min(1),
  demographics: z
    .object({
      name: z.string().min(1),
      dob: z.string().min(1),
      sex: z.string().optional(),
      phone: z.string().optional(),
      address: z.string().optional(),
    })
    .optional(),
  results: z.array(DiagnosticResultSchema),
  visits: z.array(EncounterSchema).optional(),
  summary_items: z.array(GroundedSummaryItemSchema).optional(),
  missing_information: z.array(z.string()).optional(),
  conflicting_information: z.array(z.string()).optional(),
});

export const AuditEventSchema = z.object({
  event_id: z.string().min(1),
  timestamp: z.string().min(1),
  actor_id: z.string().min(1),
  actor_name: z.string().min(1),
  actor_role: RoleSchema,
  facility_name: z.string().min(1),
  action: z.string().min(1),
  target_patient_masked: z.string().min(1),
});

export const AuditTrailResponseSchema = z.object({
  events: z.array(AuditEventSchema),
  next_cursor: z.string().nullable().optional(),
});

export const CardIssueResponseSchema = z.object({
  patient_id: z.string().min(1),
  card_ref: z.string().min(1),
  card_status: CardStatusSchema,
  issued_at: z.string().min(1),
  issuer_facility: z.string().min(1),
  qr_payload: z.string().min(1),
  card_history: z.array(CardHistoryEntrySchema).optional(),
});

export const PatientAuthSessionSchema = z.object({
  patient: PatientSchema,
});

export const PatientPortalGrantSchema = z.object({
  grant_id: z.string().min(1),
  patient_id: z.string().min(1),
  facility_id: z.string().min(1),
  facility_name: z.string().min(1),
  actor_id: z.string().min(1),
  actor_name: z.string().min(1),
  actor_role: RoleSchema,
  scope: z.array(GrantScopeSchema),
  purpose: z.string().min(1),
  status: GrantStatusSchema,
  created_at: z.string().min(1),
  expires_at: z.string().nullable().optional(),
  server_time: z.string().min(1),
  approval_code: z.string().nullable().optional(),
  is_emergency: z.boolean().optional(),
  emergency_reason: z.string().nullable().optional(),
});

export const PatientPortalRecordsSchema = z.object({
  patient: PatientSchema,
  visits: z.array(EncounterSchema),
  results: z.array(DiagnosticResultSchema),
  access_requests: z.array(PatientPortalGrantSchema),
});

export const ExtractedDocumentFieldSchema = z.object({
  field_id: z.string().min(1),
  test_name: z.string().min(1),
  normalized_test_name: z.string().nullable().optional(),
  test_code: z.string().nullable().optional(),
  value: z.string().nullable().optional(),
  unit: z.string().nullable().optional(),
  specimen: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  page: z.number().int().min(1),
  text_span: z.string().min(1),
  verification_status: z.literal("UNVERIFIED"),
  verified_by_human: z.boolean().optional(),
});

export const DocumentExtractionPreviewSchema = z.object({
  document_id: z.string().min(1),
  filename: z.string().min(1),
  page_count: z.number().int().min(1),
  prompt_injection_detected: z.boolean(),
  warnings: z.array(z.string()),
  fields: z.array(ExtractedDocumentFieldSchema),
});
