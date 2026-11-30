-- =============================================================================
-- ILERA Synthetic Demo Data Seed (Idempotent)
-- =============================================================================
-- Note: Demo staff login accounts in auth.users are provisioned by running:
--   cd ilera-web && npm run supabase:seed
-- This SQL file seeds facilities, staff_profiles metadata, synthetic patients,
-- card history, diagnostic results, audit events, and check-in baselines.
-- =============================================================================

INSERT INTO public.facilities (facility_id, name, verification_status)
VALUES
  ('fac_hospital_a', 'Hospital A — Ikeja Community Health Center (Synthetic)', 'VERIFIED'),
  ('fac_hospital_b', 'Hospital B — Lagos Island General Annex (Synthetic)', 'VERIFIED')
ON CONFLICT (facility_id) DO UPDATE SET
  name = EXCLUDED.name,
  verification_status = EXCLUDED.verification_status;

INSERT INTO public.staff_profiles (staff_id, name, email, role, facility_id)
VALUES
  ('stf_clerk_a', 'Bola Adesina (Synthetic)', 'clerk.a@ilera.demo', 'REGISTRATION_CLERK', 'fac_hospital_a'),
  ('stf_lab_a', 'Kemi Balogun (Synthetic)', 'lab.a@ilera.demo', 'LAB_PERSONNEL', 'fac_hospital_a'),
  ('stf_clerk_b', 'Seyi Ogunleye (Synthetic)', 'clerk.b@ilera.demo', 'REGISTRATION_CLERK', 'fac_hospital_b'),
  ('stf_clinician_b', 'Dr. Ngozi Eze (Synthetic)', 'clinician.b@ilera.demo', 'CLINICIAN', 'fac_hospital_b'),
  ('stf_admin_b', 'Damilola Lawal (Synthetic)', 'admin.b@ilera.demo', 'FACILITY_ADMIN', 'fac_hospital_b')
ON CONFLICT (staff_id) DO UPDATE SET
  name = EXCLUDED.name,
  email = EXCLUDED.email,
  role = EXCLUDED.role,
  facility_id = EXCLUDED.facility_id;

INSERT INTO public.patients (
  patient_id, name, dob, sex, phone, address, next_of_kin,
  card_ref, card_status, issued_at, issuer_facility
)
VALUES
  (
    'ILR-4829-K2M1',
    'Amara Okafor (Synthetic)',
    '1988-04-14',
    'Female',
    '0800-000-0101',
    '14 Allen Demo Street, Ikeja (Synthetic)',
    'Chuka Okafor (Synthetic)',
    'crd_syn_active_001',
    'ACTIVE',
    NOW() - INTERVAL '18 days',
    'Hospital A — Ikeja Community Health Center (Synthetic)'
  ),
  (
    'ILR-7391-P4N8',
    'Chidi Nwosu (Synthetic)',
    '1976-09-22',
    'Male',
    '0800-000-0202',
    '8 Broad Demo Avenue, Lagos Island (Synthetic)',
    'Ify Nwosu (Synthetic)',
    'crd_syn_revoked_002',
    'REVOKED',
    NOW() - INTERVAL '42 days',
    'Hospital A — Ikeja Community Health Center (Synthetic)'
  )
ON CONFLICT (patient_id) DO NOTHING;

INSERT INTO public.card_history (patient_id, card_ref, status, issued_at, revoked_at, issuer_facility)
VALUES
  (
    'ILR-4829-K2M1',
    'crd_syn_active_001',
    'ACTIVE',
    NOW() - INTERVAL '18 days',
    NULL,
    'Hospital A — Ikeja Community Health Center (Synthetic)'
  ),
  (
    'ILR-7391-P4N8',
    'crd_syn_revoked_002',
    'REVOKED',
    NOW() - INTERVAL '42 days',
    NOW() - INTERVAL '4 days',
    'Hospital A — Ikeja Community Health Center (Synthetic)'
  )
ON CONFLICT (card_ref) DO NOTHING;

INSERT INTO public.diagnostic_results (
  result_id, patient_id, test_code, display_name, date, value, unit,
  specimen, report, source, facility_id, verification_status, recorded_at, recorded_by
)
VALUES
  (
    'res_syn_fbc_001',
    'ILR-4829-K2M1',
    '58410-2',
    'Full Blood Count (FBC)',
    (NOW() - INTERVAL '6 days')::DATE,
    '13.4',
    'g/dL',
    'whole blood',
    'Hemoglobin 13.4 g/dL, WBC 6.2 10*9/L, Platelets 245 10*9/L (Synthetic).',
    'Hospital A — Ikeja Community Health Center (Synthetic)',
    'fac_hospital_a',
    'VERIFIED',
    NOW() - INTERVAL '6 days',
    'stf_lab_a'
  ),
  (
    'res_syn_fbg_002',
    'ILR-4829-K2M1',
    '1558-6',
    'Fasting Blood Glucose (FBG)',
    (NOW() - INTERVAL '45 days')::DATE,
    '94',
    'mg/dL',
    'serum or plasma',
    'Fasting plasma glucose 94 mg/dL — older than 30-day review notice window (Synthetic).',
    'Hospital A — Ikeja Community Health Center (Synthetic)',
    'fac_hospital_a',
    'VERIFIED',
    NOW() - INTERVAL '45 days',
    'stf_lab_a'
  ),
  (
    'res_syn_hbsag_003',
    'ILR-4829-K2M1',
    '5196-1',
    'Hepatitis B Surface Antigen (HBsAg)',
    (NOW() - INTERVAL '10 days')::DATE,
    'Non-reactive',
    'qualitative',
    'serum or plasma',
    'Patient-uploaded paper slip awaiting laboratory verification (Synthetic).',
    'Patient-uploaded document (Unverified)',
    NULL,
    'UNVERIFIED',
    NOW() - INTERVAL '10 days',
    NULL
  ),
  (
    'res_syn_mp_004',
    'ILR-4829-K2M1',
    '51587-4',
    'Malaria Parasite Microscopy (MP)',
    (NOW() - INTERVAL '12 days')::DATE,
    'Negative',
    'qualitative',
    'whole blood',
    'No malaria parasites seen on thick film 12 days ago (Synthetic).',
    'Hospital A — Ikeja Community Health Center (Synthetic)',
    'fac_hospital_a',
    'VERIFIED',
    NOW() - INTERVAL '12 days',
    'stf_lab_a'
  )
ON CONFLICT (result_id) DO NOTHING;

INSERT INTO public.audit_events (
  event_id, timestamp, actor_id, actor_name, actor_role, facility_name, action, target_patient_masked
)
VALUES
  (
    'aud_syn_001',
    NOW() - INTERVAL '18 days',
    'stf_clerk_a',
    'Bola Adesina (Synthetic)',
    'REGISTRATION_CLERK',
    'Hospital A — Ikeja Community Health Center (Synthetic)',
    'PATIENT_ENROLLED',
    'ILR-****K2M1'
  ),
  (
    'aud_syn_002',
    NOW() - INTERVAL '18 days',
    'stf_clerk_a',
    'Bola Adesina (Synthetic)',
    'REGISTRATION_CLERK',
    'Hospital A — Ikeja Community Health Center (Synthetic)',
    'CARD_ISSUED',
    'ILR-****K2M1'
  ),
  (
    'aud_syn_003',
    NOW() - INTERVAL '6 days',
    'stf_lab_a',
    'Kemi Balogun (Synthetic)',
    'LAB_PERSONNEL',
    'Hospital A — Ikeja Community Health Center (Synthetic)',
    'RESULT_SUBMITTED',
    'ILR-****K2M1'
  )
ON CONFLICT (event_id) DO NOTHING;

-- Seed simulated registration timing baseline only if empty
INSERT INTO public.registration_benchmarks (mode, duration_seconds, is_synthetic_baseline)
SELECT v.mode, v.duration_seconds, TRUE
FROM (
  VALUES
    ('manual_reentry', 245),
    ('manual_reentry', 210),
    ('manual_reentry', 260),
    ('card_assisted', 42),
    ('card_assisted', 36),
    ('card_assisted', 48)
) AS v(mode, duration_seconds)
WHERE NOT EXISTS (
  SELECT 1 FROM public.registration_benchmarks WHERE is_synthetic_baseline = TRUE
);
