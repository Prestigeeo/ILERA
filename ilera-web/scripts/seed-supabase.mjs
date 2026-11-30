import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");

function log(msg) {
  process.stdout.write(`${msg}\n`);
}

function fail(msg) {
  process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(1);
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(WEB_ROOT, ".env.local"));
loadEnvFile(path.join(WEB_ROOT, ".env"));

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!supabaseUrl || !serviceRoleKey) {
  fail(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in ilera-web/.env.local."
  );
}

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const DEMO_FACILITIES = [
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

const DEMO_ACCOUNTS = [
  {
    staff_id: "stf_clerk_a",
    name: "Bola Adesina (Synthetic)",
    email: "clerk.a@ilera.demo",
    password: process.env.ILERA_DEMO_PASSWORD || "DemoPass2026!",
    role: "REGISTRATION_CLERK",
    facility_id: "fac_hospital_a",
  },
  {
    staff_id: "stf_lab_a",
    name: "Kemi Balogun (Synthetic)",
    email: "lab.a@ilera.demo",
    password: process.env.ILERA_DEMO_PASSWORD || "DemoPass2026!",
    role: "LAB_PERSONNEL",
    facility_id: "fac_hospital_a",
  },
  {
    staff_id: "stf_clerk_b",
    name: "Seyi Ogunleye (Synthetic)",
    email: "clerk.b@ilera.demo",
    password: process.env.ILERA_DEMO_PASSWORD || "DemoPass2026!",
    role: "REGISTRATION_CLERK",
    facility_id: "fac_hospital_b",
  },
  {
    staff_id: "stf_clinician_b",
    name: "Dr. Ngozi Eze (Synthetic)",
    email: "clinician.b@ilera.demo",
    password: process.env.ILERA_DEMO_PASSWORD || "DemoPass2026!",
    role: "CLINICIAN",
    facility_id: "fac_hospital_b",
  },
  {
    staff_id: "stf_admin_b",
    name: "Damilola Lawal (Synthetic)",
    email: "admin.b@ilera.demo",
    password: process.env.ILERA_DEMO_PASSWORD || "DemoPass2026!",
    role: "FACILITY_ADMIN",
    facility_id: "fac_hospital_b",
  },
];

function daysAgoIso(days) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

async function ensureDemoAuthUser(acct) {
  const { data: listData, error: listErr } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (listErr) {
    fail(`Could not list Supabase Auth users: ${listErr.message}`);
  }

  const existing = listData.users.find(
    (u) => u.email?.toLowerCase() === acct.email.toLowerCase()
  );

  if (existing) {
    const { error: updateErr } = await admin.auth.admin.updateUserById(existing.id, {
      password: acct.password,
      email_confirm: true,
      user_metadata: {
        staff_id: acct.staff_id,
        role: acct.role,
        facility_id: acct.facility_id,
        name: acct.name,
      },
    });
    if (updateErr) {
      fail(`Could not update auth user ${acct.email}: ${updateErr.message}`);
    }
    return existing.id;
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: acct.email,
    password: acct.password,
    email_confirm: true,
    user_metadata: {
      staff_id: acct.staff_id,
      role: acct.role,
      facility_id: acct.facility_id,
      name: acct.name,
    },
  });

  if (createErr || !created.user) {
    fail(`Could not create auth user ${acct.email}: ${createErr?.message ?? "unknown error"}`);
  }

  return created.user.id;
}

async function main() {
  log("1/5 Checking database schema readiness...");
  const { error: schemaErr } = await admin
    .from("facilities")
    .select("facility_id", { head: true, count: "exact" });
  if (schemaErr) {
    fail(
      `Schema not found (${schemaErr.message}). Run supabase/migrations/20261130000001_initial_ilera_schema.sql in your Supabase SQL Editor first.`
    );
  }

  log("2/5 Upserting synthetic facilities...");
  const { error: facErr } = await admin
    .from("facilities")
    .upsert(DEMO_FACILITIES, { onConflict: "facility_id" });
  if (facErr) fail(`Failed to upsert facilities: ${facErr.message}`);

  log("3/5 Provisioning 5 demo staff accounts in Supabase Auth & staff_profiles...");
  for (const acct of DEMO_ACCOUNTS) {
    const authUserId = await ensureDemoAuthUser(acct);
    const { error: profileErr } = await admin.from("staff_profiles").upsert(
      {
        staff_id: acct.staff_id,
        auth_user_id: authUserId,
        name: acct.name,
        email: acct.email,
        role: acct.role,
        facility_id: acct.facility_id,
      },
      { onConflict: "staff_id" }
    );
    if (profileErr) {
      fail(`Failed to upsert staff profile ${acct.staff_id}: ${profileErr.message}`);
    }
    log(`    - Provisioned ${acct.email} (${acct.role})`);
  }

  log("4/5 Seeding synthetic patients, card history, diagnostic results, audit events, and check-in baselines...");
  const patients = [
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
      issued_at: daysAgoIso(18),
      issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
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
      issued_at: daysAgoIso(42),
      issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
    },
  ];
  const { error: patErr } = await admin
    .from("patients")
    .upsert(patients, { onConflict: "patient_id" });
  if (patErr) fail(`Failed to seed patients: ${patErr.message}`);

  const cardHistory = [
    {
      patient_id: "ILR-4829-K2M1",
      card_ref: "crd_syn_active_001",
      status: "ACTIVE",
      issued_at: daysAgoIso(18),
      revoked_at: null,
      issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
    },
    {
      patient_id: "ILR-7391-P4N8",
      card_ref: "crd_syn_revoked_002",
      status: "REVOKED",
      issued_at: daysAgoIso(42),
      revoked_at: daysAgoIso(4),
      issuer_facility: "Hospital A — Ikeja Community Health Center (Synthetic)",
    },
  ];
  const { error: histErr } = await admin
    .from("card_history")
    .upsert(cardHistory, { onConflict: "card_ref" });
  if (histErr) fail(`Failed to seed card history: ${histErr.message}`);

  const results = [
    {
      result_id: "res_syn_fbc_001",
      patient_id: "ILR-4829-K2M1",
      test_code: "58410-2",
      display_name: "Full Blood Count (FBC)",
      date: daysAgoIso(6).slice(0, 10),
      value: "13.4",
      unit: "g/dL",
      specimen: "whole blood",
      report: "Hemoglobin 13.4 g/dL, WBC 6.2 10*9/L, Platelets 245 10*9/L (Synthetic).",
      source: "Hospital A — Ikeja Community Health Center (Synthetic)",
      facility_id: "fac_hospital_a",
      verification_status: "VERIFIED",
      recorded_at: daysAgoIso(6),
      recorded_by: "stf_lab_a",
    },
    {
      result_id: "res_syn_fbg_002",
      patient_id: "ILR-4829-K2M1",
      test_code: "1558-6",
      display_name: "Fasting Blood Glucose (FBG)",
      date: daysAgoIso(45).slice(0, 10),
      value: "94",
      unit: "mg/dL",
      specimen: "serum or plasma",
      report: "Fasting plasma glucose 94 mg/dL — older than 30-day review notice window (Synthetic).",
      source: "Hospital A — Ikeja Community Health Center (Synthetic)",
      facility_id: "fac_hospital_a",
      verification_status: "VERIFIED",
      recorded_at: daysAgoIso(45),
      recorded_by: "stf_lab_a",
    },
    {
      result_id: "res_syn_hbsag_003",
      patient_id: "ILR-4829-K2M1",
      test_code: "5196-1",
      display_name: "Hepatitis B Surface Antigen (HBsAg)",
      date: daysAgoIso(10).slice(0, 10),
      value: "Non-reactive",
      unit: "qualitative",
      specimen: "serum or plasma",
      report: "Patient-uploaded paper slip awaiting laboratory verification (Synthetic).",
      source: "Patient-uploaded document (Unverified)",
      facility_id: null,
      verification_status: "UNVERIFIED",
      recorded_at: daysAgoIso(10),
      recorded_by: null,
    },
    {
      result_id: "res_syn_mp_004",
      patient_id: "ILR-4829-K2M1",
      test_code: "51587-4",
      display_name: "Malaria Parasite Microscopy (MP)",
      date: daysAgoIso(12).slice(0, 10),
      value: "Negative",
      unit: "qualitative",
      specimen: "whole blood",
      report: "No malaria parasites seen on thick film 12 days ago (Synthetic).",
      source: "Hospital A — Ikeja Community Health Center (Synthetic)",
      facility_id: "fac_hospital_a",
      verification_status: "VERIFIED",
      recorded_at: daysAgoIso(12),
      recorded_by: "stf_lab_a",
    },
  ];
  const { error: resErr } = await admin
    .from("diagnostic_results")
    .upsert(results, { onConflict: "result_id" });
  if (resErr) fail(`Failed to seed diagnostic results: ${resErr.message}`);

  const auditEvents = [
    {
      event_id: "aud_syn_001",
      timestamp: daysAgoIso(18),
      actor_id: "stf_clerk_a",
      actor_name: "Bola Adesina (Synthetic)",
      actor_role: "REGISTRATION_CLERK",
      facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
      action: "PATIENT_ENROLLED",
      target_patient_masked: "ILR-****K2M1",
    },
    {
      event_id: "aud_syn_002",
      timestamp: daysAgoIso(18),
      actor_id: "stf_clerk_a",
      actor_name: "Bola Adesina (Synthetic)",
      actor_role: "REGISTRATION_CLERK",
      facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
      action: "CARD_ISSUED",
      target_patient_masked: "ILR-****K2M1",
    },
    {
      event_id: "aud_syn_003",
      timestamp: daysAgoIso(6),
      actor_id: "stf_lab_a",
      actor_name: "Kemi Balogun (Synthetic)",
      actor_role: "LAB_PERSONNEL",
      facility_name: "Hospital A — Ikeja Community Health Center (Synthetic)",
      action: "RESULT_SUBMITTED",
      target_patient_masked: "ILR-****K2M1",
    },
  ];
  const { error: audErr } = await admin
    .from("audit_events")
    .upsert(auditEvents, { onConflict: "event_id" });
  if (audErr) fail(`Failed to seed audit events: ${audErr.message}`);

  const { count: baselineCount } = await admin
    .from("registration_benchmarks")
    .select("id", { head: true, count: "exact" })
    .eq("is_synthetic_baseline", true);

  if (!baselineCount || baselineCount === 0) {
    const { error: benchErr } = await admin.from("registration_benchmarks").insert([
      { mode: "manual_reentry", duration_seconds: 245, is_synthetic_baseline: true },
      { mode: "manual_reentry", duration_seconds: 210, is_synthetic_baseline: true },
      { mode: "manual_reentry", duration_seconds: 260, is_synthetic_baseline: true },
      { mode: "card_assisted", duration_seconds: 42, is_synthetic_baseline: true },
      { mode: "card_assisted", duration_seconds: 36, is_synthetic_baseline: true },
      { mode: "card_assisted", duration_seconds: 48, is_synthetic_baseline: true },
    ]);
    if (benchErr) fail(`Failed to seed registration benchmarks: ${benchErr.message}`);
  }

  log("5/5 Ensuring private storage bucket 'clinical-documents' exists...");
  const { data: buckets } = await admin.storage.listBuckets();
  const hasBucket = (buckets ?? []).some((b) => b.id === "clinical-documents");
  if (!hasBucket) {
    const { error: bucketErr } = await admin.storage.createBucket("clinical-documents", {
      public: false,
      fileSizeLimit: 10 * 1024 * 1024,
      allowedMimeTypes: [
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/webp",
        "text/plain",
      ],
    });
    if (bucketErr) {
      log(`    (Note: bucket creation returned: ${bucketErr.message})`);
    }
  }

  log("\nSupabase seeding completed successfully!");
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
});
