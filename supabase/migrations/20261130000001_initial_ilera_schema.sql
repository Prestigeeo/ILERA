-- =============================================================================
-- ILERA Core Clinical & Sustainability Platform — Supabase PostgreSQL Schema
-- =============================================================================
-- Synthetic/staging healthcare workflow schema with strict Row-Level Security
-- (RLS), role-based clinical isolation (NDPA 2023 / PRD FR-04 & FR-07),
-- idempotent clinician decision constraints, immutable audit trail, and
-- private clinical document storage.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Facilities & Staff Profiles (linked to auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facilities (
  facility_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'VERIFIED'
    CHECK (verification_status IN ('VERIFIED', 'UNVERIFIED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.staff_profiles (
  staff_id TEXT PRIMARY KEY,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL
    CHECK (role IN ('REGISTRATION_CLERK', 'CLINICIAN', 'LAB_PERSONNEL', 'FACILITY_ADMIN')),
  facility_id TEXT NOT NULL REFERENCES public.facilities(facility_id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_profiles_auth_user_id ON public.staff_profiles(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_staff_profiles_email_lower ON public.staff_profiles(LOWER(email));

-- -----------------------------------------------------------------------------
-- 2. Patients & ISO ID-1 Health Card Lifecycle
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patients (
  patient_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  dob DATE NOT NULL,
  sex TEXT,
  phone TEXT,
  address TEXT,
  next_of_kin TEXT,
  card_ref TEXT NOT NULL DEFAULT '',
  card_status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (card_status IN ('ACTIVE', 'REVOKED', 'REISSUED')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  issuer_facility TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_patients_card_ref ON public.patients(card_ref) WHERE card_ref <> '';
CREATE INDEX IF NOT EXISTS idx_patients_dob_phone ON public.patients(dob, phone);
CREATE INDEX IF NOT EXISTS idx_patients_name_lower ON public.patients(LOWER(name));

CREATE TABLE IF NOT EXISTS public.card_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id TEXT NOT NULL REFERENCES public.patients(patient_id) ON DELETE CASCADE,
  card_ref TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED', 'REISSUED')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoke_reason TEXT,
  issuer_facility TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_card_history_patient_id ON public.card_history(patient_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_card_history_card_ref ON public.card_history(card_ref);

-- -----------------------------------------------------------------------------
-- 3. Patient Consent Access Requests & Time-Limited Grants (FR-04)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.access_grants (
  grant_id TEXT PRIMARY KEY,
  request_id TEXT UNIQUE NOT NULL,
  patient_id TEXT NOT NULL REFERENCES public.patients(patient_id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES public.facilities(facility_id) ON DELETE RESTRICT,
  facility_name TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES public.staff_profiles(staff_id) ON DELETE RESTRICT,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL
    CHECK (actor_role IN ('REGISTRATION_CLERK', 'CLINICIAN', 'LAB_PERSONNEL', 'FACILITY_ADMIN')),
  scope TEXT[] NOT NULL DEFAULT '{}',
  purpose TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'DENIED', 'EXPIRED', 'REVOKED')),
  simulated_otp TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_grants_lookup
  ON public.access_grants(patient_id, facility_id, status, created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. Encounters & Check-In Timing Benchmarks (FR-05)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.encounters (
  encounter_id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(patient_id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES public.facilities(facility_id) ON DELETE RESTRICT,
  actor_id TEXT REFERENCES public.staff_profiles(staff_id) ON DELETE SET NULL,
  visit_type TEXT NOT NULL,
  department TEXT NOT NULL,
  presenting_complaint TEXT NOT NULL,
  registration_duration_seconds INTEGER
    CHECK (registration_duration_seconds IS NULL OR registration_duration_seconds >= 0),
  registration_mode TEXT
    CHECK (registration_mode IS NULL OR registration_mode IN ('card_assisted', 'manual_reentry')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_encounters_patient_id ON public.encounters(patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.registration_benchmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mode TEXT NOT NULL CHECK (mode IN ('manual_reentry', 'card_assisted')),
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
  is_synthetic_baseline BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 5. Diagnostic Results (FR-06, FR-07)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.diagnostic_results (
  result_id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(patient_id) ON DELETE CASCADE,
  test_code TEXT NOT NULL,
  display_name TEXT NOT NULL,
  date DATE NOT NULL,
  value TEXT,
  unit TEXT,
  specimen TEXT,
  report TEXT,
  source TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(facility_id) ON DELETE SET NULL,
  verification_status TEXT NOT NULL DEFAULT 'VERIFIED'
    CHECK (verification_status IN ('VERIFIED', 'UNVERIFIED')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  recorded_by TEXT REFERENCES public.staff_profiles(staff_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_results_patient_date
  ON public.diagnostic_results(patient_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_diagnostic_results_patient_code
  ON public.diagnostic_results(patient_id, test_code);

-- -----------------------------------------------------------------------------
-- 6. Proposed Test Orders & Idempotent Clinician Decisions (FR-08, FR-09, FR-10)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.test_orders (
  order_id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(patient_id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES public.facilities(facility_id) ON DELETE RESTRICT,
  actor_id TEXT NOT NULL REFERENCES public.staff_profiles(staff_id) ON DELETE RESTRICT,
  test_code TEXT NOT NULL,
  test_name TEXT NOT NULL,
  specimen TEXT,
  indication TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_test_orders_patient_id ON public.test_orders(patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.clinician_decisions (
  decision_id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  order_id TEXT UNIQUE NOT NULL REFERENCES public.test_orders(order_id) ON DELETE CASCADE,
  patient_id TEXT REFERENCES public.patients(patient_id) ON DELETE SET NULL,
  result_id TEXT REFERENCES public.diagnostic_results(result_id) ON DELETE SET NULL,
  outcome TEXT NOT NULL
    CHECK (outcome IN (
      'REUSED_PRIOR_RESULT',
      'REPEAT_CLINICALLY_NECESSARY',
      'DEFERRED',
      'REJECTED_PRIOR_RESULT'
    )),
  reason TEXT,
  otherwise_planned BOOLEAN,
  repeat_order_performed BOOLEAN,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_id TEXT NOT NULL REFERENCES public.staff_profiles(staff_id) ON DELETE RESTRICT,
  facility_id TEXT NOT NULL REFERENCES public.facilities(facility_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_clinician_decisions_outcome ON public.clinician_decisions(outcome);
CREATE INDEX IF NOT EXISTS idx_clinician_decisions_facility ON public.clinician_decisions(facility_id);

-- -----------------------------------------------------------------------------
-- 7. Audit Trail (FR-11 — Masked Patient IDs, Zero Clinical Values)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_events (
  event_id TEXT PRIMARY KEY,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL
    CHECK (actor_role IN ('REGISTRATION_CLERK', 'CLINICIAN', 'LAB_PERSONNEL', 'FACILITY_ADMIN')),
  facility_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target_patient_masked TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_events_timestamp ON public.audit_events(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_action ON public.audit_events(action);

-- -----------------------------------------------------------------------------
-- 8. Document Extraction Previews (P1 Module A — Always UNVERIFIED)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_extractions (
  document_id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(patient_id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES public.staff_profiles(staff_id) ON DELETE SET NULL,
  facility_id TEXT REFERENCES public.facilities(facility_id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  storage_path TEXT,
  sha256 TEXT,
  page_count INTEGER NOT NULL DEFAULT 1,
  prompt_injection_detected BOOLEAN NOT NULL DEFAULT FALSE,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_extractions_patient
  ON public.document_extractions(patient_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 9. Updated-At Trigger for Patients
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patients_updated_at ON public.patients;
CREATE TRIGGER trg_patients_updated_at
  BEFORE UPDATE ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 10. Row-Level Security (RLS) Helpers & Policies
-- -----------------------------------------------------------------------------
-- Defense in depth: API routes verify sessions, roles, and active grants
-- server-side, AND Postgres RLS blocks any unauthorized direct client access
-- (including zero clinical data access for REGISTRATION_CLERK and anon).

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.staff_profiles WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_staff_facility_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT facility_id FROM public.staff_profiles WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_active_grant(p_patient_id TEXT, p_scope TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.access_grants g
    WHERE g.patient_id = p_patient_id
      AND g.facility_id = public.current_staff_facility_id()
      AND g.status = 'APPROVED'
      AND (g.expires_at IS NULL OR g.expires_at > NOW())
      AND p_scope = ANY(g.scope)
  );
$$;

-- Enable RLS on all tables
ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_benchmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagnostic_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinician_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_extractions ENABLE ROW LEVEL SECURITY;

-- Facilities: authenticated staff may read facilities
DROP POLICY IF EXISTS facilities_select_authenticated ON public.facilities;
CREATE POLICY facilities_select_authenticated
  ON public.facilities FOR SELECT TO authenticated
  USING (TRUE);

-- Staff profiles: authenticated staff may read only their own profile
DROP POLICY IF EXISTS staff_profiles_select_self ON public.staff_profiles;
CREATE POLICY staff_profiles_select_self
  ON public.staff_profiles FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid());

-- Patients: authenticated staff may read basic patient rows; only clerks/admins may insert/update
DROP POLICY IF EXISTS patients_select_authenticated ON public.patients;
CREATE POLICY patients_select_authenticated
  ON public.patients FOR SELECT TO authenticated
  USING (public.current_staff_role() IS NOT NULL);

DROP POLICY IF EXISTS patients_write_clerk_admin ON public.patients;
CREATE POLICY patients_write_clerk_admin
  ON public.patients FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() IN ('REGISTRATION_CLERK', 'FACILITY_ADMIN'));

DROP POLICY IF EXISTS patients_update_clerk_admin ON public.patients;
CREATE POLICY patients_update_clerk_admin
  ON public.patients FOR UPDATE TO authenticated
  USING (public.current_staff_role() IN ('REGISTRATION_CLERK', 'FACILITY_ADMIN'));

-- Card history: readable by authenticated staff, writable by clerks/admins
DROP POLICY IF EXISTS card_history_select_authenticated ON public.card_history;
CREATE POLICY card_history_select_authenticated
  ON public.card_history FOR SELECT TO authenticated
  USING (public.current_staff_role() IS NOT NULL);

DROP POLICY IF EXISTS card_history_write_clerk_admin ON public.card_history;
CREATE POLICY card_history_write_clerk_admin
  ON public.card_history FOR ALL TO authenticated
  USING (public.current_staff_role() IN ('REGISTRATION_CLERK', 'FACILITY_ADMIN'))
  WITH CHECK (public.current_staff_role() IN ('REGISTRATION_CLERK', 'FACILITY_ADMIN'));

-- Access grants: facility-scoped visibility for authenticated staff
DROP POLICY IF EXISTS access_grants_select_facility ON public.access_grants;
CREATE POLICY access_grants_select_facility
  ON public.access_grants FOR SELECT TO authenticated
  USING (facility_id = public.current_staff_facility_id());

-- Encounters: clerks & clinicians at the same facility
DROP POLICY IF EXISTS encounters_select_facility ON public.encounters;
CREATE POLICY encounters_select_facility
  ON public.encounters FOR SELECT TO authenticated
  USING (
    facility_id = public.current_staff_facility_id()
    AND public.current_staff_role() IN ('REGISTRATION_CLERK', 'CLINICIAN', 'FACILITY_ADMIN')
  );

-- Registration benchmarks: clinicians & admins for impact reporting
DROP POLICY IF EXISTS registration_benchmarks_select_impact ON public.registration_benchmarks;
CREATE POLICY registration_benchmarks_select_impact
  ON public.registration_benchmarks FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('CLINICIAN', 'FACILITY_ADMIN'));

-- Diagnostic results: STRICTLY BLOCKS REGISTRATION_CLERK & requires active grant
DROP POLICY IF EXISTS diagnostic_results_select_granted ON public.diagnostic_results;
CREATE POLICY diagnostic_results_select_granted
  ON public.diagnostic_results FOR SELECT TO authenticated
  USING (
    public.current_staff_role() IN ('CLINICIAN', 'LAB_PERSONNEL')
    AND public.has_active_grant(patient_id, 'DIAGNOSTIC_RESULTS')
  );

DROP POLICY IF EXISTS diagnostic_results_insert_lab ON public.diagnostic_results;
CREATE POLICY diagnostic_results_insert_lab
  ON public.diagnostic_results FOR INSERT TO authenticated
  WITH CHECK (
    public.current_staff_role() = 'LAB_PERSONNEL'
    AND (
      public.has_active_grant(patient_id, 'DIAGNOSTIC_RESULTS')
      OR public.has_active_grant(patient_id, 'DEMOGRAPHICS')
    )
  );

-- Test orders: clinicians only
DROP POLICY IF EXISTS test_orders_clinician_only ON public.test_orders;
CREATE POLICY test_orders_clinician_only
  ON public.test_orders FOR ALL TO authenticated
  USING (public.current_staff_role() = 'CLINICIAN')
  WITH CHECK (public.current_staff_role() = 'CLINICIAN');

-- Clinician decisions: clinicians & facility admins can read; clinicians can insert
DROP POLICY IF EXISTS clinician_decisions_select_impact ON public.clinician_decisions;
CREATE POLICY clinician_decisions_select_impact
  ON public.clinician_decisions FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('CLINICIAN', 'FACILITY_ADMIN'));

DROP POLICY IF EXISTS clinician_decisions_insert_clinician ON public.clinician_decisions;
CREATE POLICY clinician_decisions_insert_clinician
  ON public.clinician_decisions FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() = 'CLINICIAN');

-- Audit events: clinicians & facility admins only (append-only for authenticated users)
DROP POLICY IF EXISTS audit_events_select_impact ON public.audit_events;
CREATE POLICY audit_events_select_impact
  ON public.audit_events FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('CLINICIAN', 'FACILITY_ADMIN'));

-- Document extractions: clinicians & lab personnel only
DROP POLICY IF EXISTS document_extractions_clinical ON public.document_extractions;
CREATE POLICY document_extractions_clinical
  ON public.document_extractions FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('CLINICIAN', 'LAB_PERSONNEL'));

-- -----------------------------------------------------------------------------
-- 11. Private Storage Bucket for Synthetic Clinical Document Uploads (Module A)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'clinical-documents',
  'clinical-documents',
  FALSE,
  10485760,
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS clinical_docs_select_clinical ON storage.objects;
CREATE POLICY clinical_docs_select_clinical
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'clinical-documents'
    AND public.current_staff_role() IN ('CLINICIAN', 'LAB_PERSONNEL')
  );

DROP POLICY IF EXISTS clinical_docs_insert_clinical ON storage.objects;
CREATE POLICY clinical_docs_insert_clinical
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'clinical-documents'
    AND public.current_staff_role() IN ('CLINICIAN', 'LAB_PERSONNEL')
  );
