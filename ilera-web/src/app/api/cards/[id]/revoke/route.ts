import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  recordAuditEvent,
  type CardHistoryDbRow,
  type PatientDbRow,
} from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "REGISTRATION_CLERK" && auth.staff.role !== "FACILITY_ADMIN") {
      return jsonError(403, "ROLE_FORBIDDEN", "Only clerks or facility admins may revoke cards.");
    }

    const { id } = await context.params;
    const cardRef = decodeURIComponent(id);
    const body = (await request.json().catch(() => ({}))) as { reason?: string };

    const admin = createSupabaseAdminClient();
    const { data: patient } = await admin
      .from("patients")
      .select("*")
      .eq("card_ref", cardRef)
      .maybeSingle<PatientDbRow>();

    if (!patient) {
      return jsonError(404, "NOT_FOUND", "We could not find that card.");
    }

    const nowIso = new Date().toISOString();

    await admin
      .from("patients")
      .update({ card_status: "REVOKED" })
      .eq("patient_id", patient.patient_id);

    await admin
      .from("card_history")
      .update({
        status: "REVOKED",
        revoked_at: nowIso,
        revoke_reason: body.reason?.trim() || null,
      })
      .eq("card_ref", cardRef);

    const { data: history } = await admin
      .from("card_history")
      .select("card_ref, status, issued_at, revoked_at, issuer_facility")
      .eq("patient_id", patient.patient_id)
      .order("issued_at", { ascending: false })
      .returns<CardHistoryDbRow[]>();

    await recordAuditEvent(admin, auth.staff, "CARD_REVOKED", patient.patient_id);

    return NextResponse.json({
      patient_id: patient.patient_id,
      card_ref: patient.card_ref,
      card_status: "REVOKED",
      issued_at: patient.issued_at,
      issuer_facility: patient.issuer_facility ?? auth.staff.facility_name,
      qr_payload: patient.card_ref,
      card_history: history ?? [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
