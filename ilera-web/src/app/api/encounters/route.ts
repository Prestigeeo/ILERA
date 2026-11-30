import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import { findValidGrantDb, recordAuditEvent } from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "REGISTRATION_CLERK" && auth.staff.role !== "CLINICIAN") {
      return jsonError(403, "ROLE_FORBIDDEN", "Only clerks or clinicians may create encounters.");
    }

    const body = (await request.json().catch(() => ({}))) as {
      patient_id?: string;
      visit_type?: string;
      department?: string;
      presenting_complaint?: string;
      registration_duration_seconds?: number;
      registration_mode?: "card_assisted" | "manual_reentry";
    };

    const patientId = body.patient_id?.trim() ?? "";
    const visitType = body.visit_type?.trim() ?? "";
    const department = body.department?.trim() ?? "";
    const complaint = body.presenting_complaint?.trim() ?? "";

    if (!patientId || !visitType || !department || !complaint) {
      return jsonError(422, "VALIDATION_ERROR", "Check the highlighted encounter fields.");
    }

    const admin = createSupabaseAdminClient();
    const grant = await findValidGrantDb(admin, patientId, auth.staff, "DEMOGRAPHICS");
    if (!grant && auth.staff.role === "REGISTRATION_CLERK") {
      return jsonError(403, "GRANT_REQUIRED", "Active demographics consent grant is required.");
    }

    const encounterId = `ENC-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const createdAt = new Date().toISOString();
    const duration =
      typeof body.registration_duration_seconds === "number" &&
      Number.isFinite(body.registration_duration_seconds) &&
      body.registration_duration_seconds >= 0
        ? Math.round(body.registration_duration_seconds)
        : null;
    const mode =
      body.registration_mode === "manual_reentry" || body.registration_mode === "card_assisted"
        ? body.registration_mode
        : null;

    const { error } = await admin.from("encounters").insert({
      encounter_id: encounterId,
      patient_id: patientId,
      facility_id: auth.staff.facility_id,
      actor_id: auth.staff.staff_id,
      visit_type: visitType,
      department,
      presenting_complaint: complaint,
      registration_duration_seconds: duration,
      registration_mode: mode,
      created_at: createdAt,
    });

    if (error) {
      return jsonError(500, "DB_ERROR", "Could not save encounter.");
    }

    if (duration !== null && duration > 0) {
      await admin.from("registration_benchmarks").insert({
        mode: mode ?? "card_assisted",
        duration_seconds: duration,
        is_synthetic_baseline: false,
      });
    }

    await recordAuditEvent(admin, auth.staff, "ENCOUNTER_CREATED", patientId);

    return NextResponse.json(
      {
        encounter_id: encounterId,
        patient_id: patientId,
        facility_id: auth.staff.facility_id,
        visit_type: visitType,
        department,
        presenting_complaint: complaint,
        created_at: createdAt,
        ...(duration !== null ? { registration_duration_seconds: duration } : {}),
        ...(mode ? { registration_mode: mode } : {}),
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
