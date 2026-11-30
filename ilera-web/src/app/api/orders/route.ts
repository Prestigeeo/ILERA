import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import { findValidGrantDb } from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "CLINICIAN") {
      return jsonError(403, "ROLE_FORBIDDEN", "Only clinicians may create diagnostic orders.");
    }

    const body = (await request.json().catch(() => ({}))) as {
      patient_id?: string;
      test_code?: string;
      test_name?: string;
      specimen?: string;
      indication?: string;
    };

    const patientId = body.patient_id?.trim() ?? "";
    const testCode = body.test_code?.trim() ?? "";
    const testName = body.test_name?.trim() ?? "";

    if (!patientId || !testCode || !testName) {
      return jsonError(422, "VALIDATION_ERROR", "patient_id, test_code, and test_name are required.");
    }

    const admin = createSupabaseAdminClient();
    const grant = await findValidGrantDb(admin, patientId, auth.staff, "DIAGNOSTIC_RESULTS");
    if (!grant) {
      return jsonError(403, "GRANT_REQUIRED", "Active diagnostic results grant is required.");
    }

    const orderId = `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const createdAt = new Date().toISOString();

    const { error } = await admin.from("test_orders").insert({
      order_id: orderId,
      patient_id: patientId,
      facility_id: auth.staff.facility_id,
      actor_id: auth.staff.staff_id,
      test_code: testCode,
      test_name: testName,
      specimen: body.specimen?.trim() || null,
      indication: body.indication?.trim() || null,
      created_at: createdAt,
    });

    if (error) {
      return jsonError(500, "DB_ERROR", "Could not create diagnostic order.");
    }

    return NextResponse.json(
      {
        order_id: orderId,
        patient_id: patientId,
        test_code: testCode,
        test_name: testName,
        ...(body.specimen?.trim() ? { specimen: body.specimen.trim() } : {}),
        ...(body.indication?.trim() ? { indication: body.indication.trim() } : {}),
        created_at: createdAt,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
