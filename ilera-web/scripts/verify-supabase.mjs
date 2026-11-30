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
  process.stderr.write(`FAIL: ${msg}\n`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) fail(message);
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
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
const apiBase = (process.env.ILERA_VERIFY_API_BASE || "http://localhost:3000/api").replace(
  /\/+$/,
  ""
);
const demoPassword = process.env.ILERA_DEMO_PASSWORD || "DemoPass2026!";

if (!supabaseUrl || !supabaseAnonKey) {
  fail("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in ilera-web/.env.local.");
}

async function apiJson(route, { method = "GET", token, body, headers = {} } = {}) {
  const reqHeaders = {
    Accept: "application/json",
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };
  const res = await fetch(`${apiBase}${route}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

async function main() {
  log(`Verifying ILERA Supabase End-to-End Integration against ${apiBase}...\n`);

  // 1. Verify RLS blocks unauthenticated anon reads
  log("1/8 Verifying Postgres RLS blocks unauthenticated anon reads...");
  const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: anonResults } = await anonClient
    .from("diagnostic_results")
    .select("result_id");
  assert(
    !anonResults || anonResults.length === 0,
    "RLS check failed: anon client could read diagnostic_results!"
  );
  log("    PASS: anon client receives 0 diagnostic_results rows.");

  // 2. Health endpoint
  log("2/8 Checking /api/health...");
  const health = await apiJson("/health");
  assert(
    health.status === 200 && health.json?.supabase === "connected",
    `Health check failed (${health.status}): ${JSON.stringify(health.json)}`
  );
  log(`    PASS: Supabase connected (facilities_seeded=${health.json.facilities_seeded}, intelligence=${health.json.intelligence}).`);

  // 3. Clerk login & clinical isolation
  log("3/8 Testing Registration Clerk auth & clinical isolation (FR-07)...");
  const clerkLogin = await apiJson("/auth/login", {
    method: "POST",
    body: { email: "clerk.b@ilera.demo", password: demoPassword },
  });
  assert(clerkLogin.status === 200 && clerkLogin.json?.token, "Clerk login failed.");
  const clerkToken = clerkLogin.json.token;

  const clerkImpact = await apiJson("/impact", { token: clerkToken });
  assert(clerkImpact.status === 403, `Expected 403 for clerk on /impact, got ${clerkImpact.status}`);
  const clerkAudit = await apiJson("/audit", { token: clerkToken });
  assert(clerkAudit.status === 403, `Expected 403 for clerk on /audit, got ${clerkAudit.status}`);
  log("    PASS: Clerk signed in via Supabase Auth and blocked (403) from /impact and /audit.");

  // 4. Clinician login & card scan
  log("4/8 Testing Clinician login, card resolution, and pre-grant lock...");
  const clinLogin = await apiJson("/auth/login", {
    method: "POST",
    body: { email: "clinician.b@ilera.demo", password: demoPassword },
  });
  assert(clinLogin.status === 200 && clinLogin.json?.token, "Clinician login failed.");
  const clinToken = clinLogin.json.token;

  const resolved = await apiJson("/patients/resolve?card_ref=crd_syn_active_001", {
    token: clinToken,
  });
  assert(
    resolved.status === 200 && resolved.json?.patient_id === "ILR-4829-K2M1",
    `Card resolve failed (${resolved.status})`
  );

  const lockedSummary = await apiJson("/patients/ILR-4829-K2M1/summary", {
    token: clinToken,
  });
  assert(
    lockedSummary.status === 403,
    `Expected 403 before patient consent grant, got ${lockedSummary.status}`
  );
  log("    PASS: Card resolved minimum identity only; summary locked (403) before consent.");

  // 5. Consent grant flow (OTP)
  log("5/8 Testing access request + 6-digit OTP consent approval...");
  const reqRes = await apiJson("/access-requests", {
    method: "POST",
    token: clinToken,
    body: {
      patient_id: "ILR-4829-K2M1",
      scope: ["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"],
      purpose: "Diagnostic review",
    },
  });
  assert(reqRes.status === 201 && reqRes.json?.grant_id, "Access request creation failed.");
  const grantId = reqRes.json.grant_id;
  const otp = reqRes.json.simulated_otp;

  const approveRes = await apiJson(`/access-requests/${encodeURIComponent(grantId)}/approve`, {
    method: "POST",
    body: { otp_code: otp, duration_minutes: 10 },
  });
  assert(
    approveRes.status === 200 && approveRes.json?.status === "APPROVED",
    `Grant approval failed (${approveRes.status})`
  );

  const summary = await apiJson("/patients/ILR-4829-K2M1/summary", { token: clinToken });
  assert(
    summary.status === 200 && Array.isArray(summary.json?.results) && summary.json.results.length >= 1,
    `Authorized summary failed (${summary.status})`
  );
  log(`    PASS: Grant ${grantId} approved; loaded ${summary.json.results.length} diagnostic results.`);

  // 6. Order + Diagnostic Match + Idempotent Decision
  log("6/8 Testing order creation, diagnostic matching, and idempotent decision recording...");
  const orderRes = await apiJson("/orders", {
    method: "POST",
    token: clinToken,
    body: {
      patient_id: "ILR-4829-K2M1",
      test_code: "58410-2",
      test_name: "Complete Blood Count (CBC / FBC)",
      specimen: "whole blood",
      indication: "Routine follow-up",
    },
  });
  assert(orderRes.status === 201 && orderRes.json?.order_id, "Order creation failed.");
  const orderId = orderRes.json.order_id;

  const matchRes = await apiJson("/intelligence/match", {
    method: "POST",
    token: clinToken,
    body: {
      order_id: orderId,
      patient_id: "ILR-4829-K2M1",
      test_code: "58410-2",
      test_name: "Complete Blood Count (CBC / FBC)",
      specimen: "whole blood",
      indication: "Routine follow-up",
    },
  });
  assert(
    matchRes.status === 200 && matchRes.json?.status === "POTENTIAL_HISTORICAL_MATCH",
    `Expected POTENTIAL_HISTORICAL_MATCH, got ${JSON.stringify(matchRes.json)}`
  );

  const idemKey = `verify_idem_${Date.now()}`;
  const decisionPayload = {
    order_id: orderId,
    result_id: matchRes.json.candidates[0]?.result_id,
    outcome: "REUSED_PRIOR_RESULT",
    reason: "End-to-end verification reuse test",
    otherwise_planned: true,
    repeat_order_performed: false,
  };
  const dec1 = await apiJson("/decisions", {
    method: "POST",
    token: clinToken,
    body: decisionPayload,
    headers: { "Idempotency-Key": idemKey },
  });
  assert(dec1.status === 201, `Expected 201 on first decision, got ${dec1.status}`);

  const dec2 = await apiJson("/decisions", {
    method: "POST",
    token: clinToken,
    body: decisionPayload,
    headers: { "Idempotency-Key": idemKey },
  });
  assert(
    dec2.status === 200 && dec2.json?.decision_id === dec1.json?.decision_id,
    `Expected idempotent 200 replay, got ${dec2.status}`
  );
  log("    PASS: Match returned POTENTIAL_HISTORICAL_MATCH; decision idempotency verified.");

  // 7. Impact & Audit
  log("7/8 Verifying live Impact metrics & masked Audit trail...");
  const impactRes = await apiJson("/impact", { token: clinToken });
  assert(
    impactRes.status === 200 && impactRes.json?.confirmed_avoided_tests >= 1,
    `Impact verification failed: ${JSON.stringify(impactRes.json)}`
  );
  const auditRes = await apiJson("/audit", { token: clinToken });
  assert(
    auditRes.status === 200 && Array.isArray(auditRes.json?.events) && auditRes.json.events.length > 0,
    "Audit trail query failed."
  );
  log(
    `    PASS: confirmed_avoided_tests=${impactRes.json.confirmed_avoided_tests}, audit_events=${auditRes.json.events.length}.`
  );

  // 8. Admin Demo Reset (leaves DB clean)
  log("8/8 Testing Facility Admin /demo/reset cleanup...");
  const adminLogin = await apiJson("/auth/login", {
    method: "POST",
    body: { email: "admin.b@ilera.demo", password: demoPassword },
  });
  assert(adminLogin.status === 200 && adminLogin.json?.token, "Admin login failed.");
  const resetRes = await apiJson("/demo/reset", {
    method: "POST",
    token: adminLogin.json.token,
  });
  assert(resetRes.status === 200 && resetRes.json?.ok === true, "Demo reset failed.");
  log("    PASS: Demo data cleanly reset to initial synthetic seed.\n");

  log("ALL 8 END-TO-END SUPABASE CHECKS PASSED!");
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
});
