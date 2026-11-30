import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  computeDeterministicMatch,
  findValidGrantDb,
  mapResultRow,
  recordAuditEvent,
  type DiagnosticResultDbRow,
} from "@/lib/supabase/domain";
import { callIntelligenceMatch } from "@/lib/supabase/intelligence";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "CLINICIAN") {
      return jsonError(403, "ROLE_FORBIDDEN", "Only clinicians may run diagnostic history matching.");
    }

    const body = (await request.json().catch(() => ({}))) as {
      order_id?: string;
      patient_id?: string;
      test_code?: string;
      test_name?: string;
      specimen?: string;
      indication?: string;
    };

    const orderId = body.order_id?.trim() ?? "";
    const patientId = body.patient_id?.trim() ?? "";
    const testCode = body.test_code?.trim() ?? "";
    const testName = body.test_name?.trim() ?? "";

    if (!orderId || !patientId || !testCode || !testName) {
      return jsonError(422, "VALIDATION_ERROR", "order_id, patient_id, test_code, and test_name are required.");
    }

    const admin = createSupabaseAdminClient();
    const grant = await findValidGrantDb(admin, patientId, auth.staff, "DIAGNOSTIC_RESULTS");
    if (!grant) {
      return jsonError(403, "GRANT_REQUIRED", "Active diagnostic results grant is required.");
    }

    const { data: resultRows } = await admin
      .from("diagnostic_results")
      .select("*")
      .eq("patient_id", patientId)
      .order("date", { ascending: false })
      .returns<DiagnosticResultDbRow[]>();

    const authorizedResults = (resultRows ?? []).map(mapResultRow);

    // Demo edge-case simulation passthrough before calling Intelligence Service
    let match =
      testCode === "SIM-UNAVAILABLE"
        ? computeDeterministicMatch(authorizedResults, testCode, testName, body.indication)
        : await callIntelligenceMatch({
            staff: auth.staff,
            grantId: grant.grant_id,
            orderId,
            patientId,
            testCode,
            testName,
            specimen: body.specimen,
            indication: body.indication,
            authorizedResults,
          });

    if (!match) {
      match = computeDeterministicMatch(
        authorizedResults,
        testCode,
        testName,
        body.indication
      );
    }

    await recordAuditEvent(admin, auth.staff, "DIAGNOSTIC_MATCH_CHECKED", patientId);
    return NextResponse.json(match);
  } catch (err) {
    return handleRouteError(err);
  }
}
