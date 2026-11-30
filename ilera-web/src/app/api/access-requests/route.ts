import { NextResponse } from "next/server";
import type { GrantScope } from "@/types/domain";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  mapGrantRow,
  recordAuditEvent,
  type AccessGrantDbRow,
} from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role === "FACILITY_ADMIN") {
      return jsonError(403, "ROLE_FORBIDDEN", "Facility admins cannot request clinical patient grants.");
    }

    const body = (await request.json().catch(() => ({}))) as {
      patient_id?: string;
      scope?: GrantScope[];
      purpose?: string;
    };

    const patientId = body.patient_id?.trim() ?? "";
    const purpose = body.purpose?.trim() ?? "";
    const requestedScopes = Array.isArray(body.scope) ? body.scope : [];

    // Enforce server-side least-privilege: registration clerks may NEVER request DIAGNOSTIC_RESULTS.
    const sanitizedScopes: GrantScope[] =
      auth.staff.role === "REGISTRATION_CLERK"
        ? requestedScopes.filter((s): s is GrantScope => s === "DEMOGRAPHICS")
        : requestedScopes.filter(
            (s): s is GrantScope => s === "DEMOGRAPHICS" || s === "DIAGNOSTIC_RESULTS"
          );

    if (!patientId || !purpose || sanitizedScopes.length === 0) {
      return jsonError(422, "VALIDATION_ERROR", "Valid patient_id, scope, and purpose are required.");
    }

    const admin = createSupabaseAdminClient();
    const { data: patient } = await admin
      .from("patients")
      .select("patient_id")
      .eq("patient_id", patientId)
      .maybeSingle();

    if (!patient) {
      return jsonError(404, "NOT_FOUND", "We could not find that patient.");
    }

    const nowIso = new Date().toISOString();
    const id = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const otp = String(Math.floor(100000 + Math.random() * 900000));

    const { data: inserted, error } = await admin
      .from("access_grants")
      .insert({
        grant_id: id,
        request_id: id,
        patient_id: patientId,
        facility_id: auth.staff.facility_id,
        facility_name: auth.staff.facility_name,
        actor_id: auth.staff.staff_id,
        actor_name: auth.staff.name,
        actor_role: auth.staff.role,
        scope: sanitizedScopes,
        purpose,
        expires_at: null,
        status: "PENDING",
        simulated_otp: otp,
        created_at: nowIso,
      })
      .select("*")
      .single<AccessGrantDbRow>();

    if (error || !inserted) {
      return jsonError(500, "DB_ERROR", "Could not create access request.");
    }

    await recordAuditEvent(admin, auth.staff, "ACCESS_REQUESTED", patientId);
    return NextResponse.json(mapGrantRow(inserted), { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
