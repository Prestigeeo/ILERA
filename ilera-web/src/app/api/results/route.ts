import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  findValidGrantDb,
  mapResultRow,
  recordAuditEvent,
  type DiagnosticResultDbRow,
} from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "LAB_PERSONNEL") {
      return jsonError(403, "ROLE_FORBIDDEN", "Only lab personnel may submit verified results.");
    }

    const body = (await request.json().catch(() => ({}))) as {
      patient_id?: string;
      test_code?: string;
      display_name?: string;
      date?: string;
      value?: string;
      unit?: string;
      specimen?: string;
      report?: string;
      attested?: boolean;
    };

    const patientId = body.patient_id?.trim() ?? "";
    const testCode = body.test_code?.trim() ?? "";
    const displayName = body.display_name?.trim() ?? "";
    const date = body.date?.trim() ?? "";

    const admin = createSupabaseAdminClient();
    const grant = await findValidGrantDb(admin, patientId, auth.staff);
    if (!grant) {
      return jsonError(403, "GRANT_REQUIRED", "Active patient consent grant is required.");
    }

    if (!body.attested) {
      return jsonError(422, "VALIDATION_ERROR", "Laboratory attestation is required.", {
        field_errors: { attested: "Laboratory attestation is required." },
      });
    }

    if (!patientId || !testCode || !displayName || !date || !body.value?.trim()) {
      return jsonError(422, "VALIDATION_ERROR", "Check the highlighted result fields.");
    }

    const resultId = `res_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const recordedAt = new Date().toISOString();

    const { data: inserted, error } = await admin
      .from("diagnostic_results")
      .insert({
        result_id: resultId,
        patient_id: patientId,
        test_code: testCode,
        display_name: displayName,
        date,
        value: body.value.trim(),
        unit: body.unit?.trim() || null,
        specimen: body.specimen?.trim() || null,
        report: body.report?.trim() || null,
        source: auth.staff.facility_name,
        facility_id: auth.staff.facility_id,
        verification_status: "VERIFIED",
        recorded_at: recordedAt,
        recorded_by: auth.staff.staff_id,
      })
      .select("*")
      .single<DiagnosticResultDbRow>();

    if (error || !inserted) {
      return jsonError(500, "DB_ERROR", "Could not save laboratory result.");
    }

    await recordAuditEvent(admin, auth.staff, "RESULT_SUBMITTED", patientId);
    return NextResponse.json(mapResultRow(inserted), { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
