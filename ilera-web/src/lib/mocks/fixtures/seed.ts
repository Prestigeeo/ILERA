import type {
  AccessGrant,
  AuditEvent,
  DecisionRecord,
  DiagnosticResult,
  Encounter,
  Facility,
  Patient,
  Staff,
} from "@/types/domain";

export const DEMO_FACILITIES: Facility[] = [
  {
    facility_id: "fac_hospital_a",
    name: "Hospital A — Ikeja Community Health Center (Synthetic)",
    verification_status: "VERIFIED",
  },
  {
    facility_id: "fac_hospital_b",
    name: "Hospital B — Lagos Island General Annex (Synthetic)",
    verification_status: "VERIFIED",
  },
];

export interface DemoAccount extends Staff {
  password: string;
  label: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    staff_id: "stf_clerk_a",
    name: "Bola Adesina (Synthetic)",
    email: "clerk.a@ilera.demo",
    password: "DemoPass2026!",
    role: "REGISTRATION_CLERK",
    facility_id: "fac_hospital_a",
    facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
    label: "Hospital A · Clerk",
  },
  {
    staff_id: "stf_lab_a",
    name: "Kemi Balogun (Synthetic)",
    email: "lab.a@ilera.demo",
    password: "DemoPass2026!",
    role: "LAB_PERSONNEL",
    facility_id: "fac_hospital_a",
    facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
    label: "Hospital A · Lab",
  },
  {
    staff_id: "stf_clerk_b",
    name: "Seyi Ogunleye (Synthetic)",
    email: "clerk.b@ilera.demo",
    password: "DemoPass2026!",
    role: "REGISTRATION_CLERK",
    facility_id: "fac_hospital_b",
    facility_name: "Hospital B — Lagos Island General Annex (Synthetic)",
    label: "Hospital B · Clerk",
  },
  {
    staff_id: "stf_clinician_b",
    name: "Dr. Ngozi Eze (Synthetic)",
    email: "clinician.b@ilera.demo",
    password: "DemoPass2026!",
    role: "CLINICIAN",
    facility_id: "fac_hospital_b",
    facility_name: "Hospital B — Lagos Island General Annex (Synthetic)",
    label: "Hospital B · Clinician",
  },
  {
    staff_id: "stf_admin_b",
    name: "Damilola Lawal (Synthetic)",
    email: "admin.b@ilera.demo",
    password: "DemoPass2026!",
    role: "FACILITY_ADMIN",
    facility_id: "fac_hospital_b",
    facility_name: "Hospital B — Lagos Island General Annex (Synthetic)",
    label: "Hospital B · Admin",
  },
];

function daysBeforeNowIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

export function createSeedPatients(): Patient[] {
  return [
    {
      patient_id: "ILR-4829-K2M1",
      name: "Amara Okafor (Synthetic)",
      dob: "1988-04-14",
      sex: "Female",
      phone: "0800-000-0101",
      address: "14 Allen Demo Street, Ikeja (Synthetic)",
      next_of_kin: "Chuka Okafor (Synthetic)",
      card_ref: "crd_syn_active_001",
      card_status: "ACTIVE",
      issued_at: daysBeforeNowIso(18),
      issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
      card_history: [
        {
          card_ref: "crd_syn_active_001",
          status: "ACTIVE",
          issued_at: daysBeforeNowIso(18),
          revoked_at: null,
          issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
        },
      ],
    },
    {
      patient_id: "ILR-7391-P4N8",
      name: "Chidi Nwosu (Synthetic)",
      dob: "1976-09-22",
      sex: "Male",
      phone: "0800-000-0202",
      address: "8 Broad Demo Avenue, Lagos Island (Synthetic)",
      next_of_kin: "Ify Nwosu (Synthetic)",
      card_ref: "crd_syn_revoked_002",
      card_status: "REVOKED",
      issued_at: daysBeforeNowIso(42),
      issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
      card_history: [
        {
          card_ref: "crd_syn_revoked_002",
          status: "REVOKED",
          issued_at: daysBeforeNowIso(42),
          revoked_at: daysBeforeNowIso(4),
          issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
        },
      ],
    },
  ];
}

export function createSeedResults(): DiagnosticResult[] {
  return [
    {
      result_id: "res_syn_fbc_001",
      patient_id: "ILR-4829-K2M1",
      test_code: "58410-2",
      display_name: "Full Blood Count (FBC)",
      date: daysBeforeNowIso(6).slice(0, 10),
      value: "13.4",
      unit: "g/dL",
      specimen: "whole blood",
      report: "Hemoglobin 13.4 g/dL, WBC 6.2 10*9/L, Platelets 245 10*9/L (Synthetic).",
      source: "Hospital A — Ikeja Community Health Center (Synthetic)",
      verification_status: "VERIFIED",
      recorded_at: daysBeforeNowIso(6),
    },
    {
      result_id: "res_syn_fbg_002",
      patient_id: "ILR-4829-K2M1",
      test_code: "1558-6",
      display_name: "Fasting Blood Glucose (FBG)",
      date: daysBeforeNowIso(45).slice(0, 10),
      value: "94",
      unit: "mg/dL",
      specimen: "serum or plasma",
      report: "Fasting plasma glucose 94 mg/dL — older than 30-day review notice window (Synthetic).",
      source: "Hospital A — Ikeja Community Health Center (Synthetic)",
      verification_status: "VERIFIED",
      recorded_at: daysBeforeNowIso(45),
    },
    {
      result_id: "res_syn_hbsag_003",
      patient_id: "ILR-4829-K2M1",
      test_code: "5196-1",
      display_name: "Hepatitis B Surface Antigen (HBsAg)",
      date: daysBeforeNowIso(10).slice(0, 10),
      value: "Non-reactive",
      unit: "qualitative",
      specimen: "serum or plasma",
      report: "Patient-uploaded paper slip awaiting laboratory verification (Synthetic).",
      source: "Patient-uploaded document (Unverified)",
      verification_status: "UNVERIFIED",
      recorded_at: daysBeforeNowIso(10),
    },
    {
      result_id: "res_syn_mp_004",
      patient_id: "ILR-4829-K2M1",
      test_code: "51587-4",
      display_name: "Malaria Parasite Microscopy (MP)",
      date: daysBeforeNowIso(12).slice(0, 10),
      value: "Negative",
      unit: "qualitative",
      specimen: "whole blood",
      report: "No malaria parasites seen on thick film 12 days ago (Synthetic).",
      source: "Hospital A — Ikeja Community Health Center (Synthetic)",
      verification_status: "VERIFIED",
      recorded_at: daysBeforeNowIso(12),
    },
  ];
}

export function createSeedAuditEvents(): AuditEvent[] {
  return [
    {
      event_id: "aud_syn_001",
      timestamp: daysBeforeNowIso(18),
      actor_id: "stf_clerk_a",
      actor_name: "Bola Adesina (Synthetic)",
      actor_role: "REGISTRATION_CLERK",
      facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
      action: "PATIENT_ENROLLED",
      target_patient_masked: "ILR-****K2M1",
    },
    {
      event_id: "aud_syn_002",
      timestamp: daysBeforeNowIso(18),
      actor_id: "stf_clerk_a",
      actor_name: "Bola Adesina (Synthetic)",
      actor_role: "REGISTRATION_CLERK",
      facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
      action: "CARD_ISSUED",
      target_patient_masked: "ILR-****K2M1",
    },
    {
      event_id: "aud_syn_003",
      timestamp: daysBeforeNowIso(6),
      actor_id: "stf_lab_a",
      actor_name: "Kemi Balogun (Synthetic)",
      actor_role: "LAB_PERSONNEL",
      facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
      action: "RESULT_SUBMITTED",
      target_patient_masked: "ILR-****K2M1",
    },
  ];
}

export function createSeedGrants(): AccessGrant[] {
  return [];
}

export function createSeedDecisions(): DecisionRecord[] {
  return [];
}

export function createSeedEncounters(): Encounter[] {
  return [];
}
