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

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "REGISTRATION_CLERK" && auth.staff.role !== "FACILITY_ADMIN") {
      return jsonError(403, "ROLE_FORBIDDEN", "Only clerks or facility admins may issue cards.");
    }

    const body = (await request.json().catch(() => ({}))) as { patient_id?: string };
    const patientId = body.patient_id?.trim();
    if (!patientId) {
      return jsonError(422, "VALIDATION_ERROR", "patient_id is required.");
    }

    const admin = createSupabaseAdminClient();
    const { data: patient } = await admin
      .from("patients")
      .select("*")
      .eq("patient_id", patientId)
      .maybeSingle<PatientDbRow>();

    if (!patient) {
      return jsonError(404, "NOT_FOUND", "We could not find that patient.");
    }

    const nowIso = new Date().toISOString();
    const cardRef =
      patient.card_ref ||
      `crd_syn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    await admin
      .from("patients")
      .update({
        card_ref: cardRef,
        card_status: "ACTIVE",
        issued_at: nowIso,
        issuer_facility: auth.staff.facility_name,
      })
      .eq("patient_id", patientId);

    await admin.from("card_history").upsert(
      {
        patient_id: patientId,
        card_ref: cardRef,
        status: "ACTIVE",
        issued_at: nowIso,
        revoked_at: null,
        issuer_facility: auth.staff.facility_name,
      },
      { onConflict: "card_ref" }
    );

    const { data: history } = await admin
      .from("card_history")
      .select("card_ref, status, issued_at, revoked_at, issuer_facility")
      .eq("patient_id", patientId)
      .order("issued_at", { ascending: false })
      .returns<CardHistoryDbRow[]>();

    await recordAuditEvent(admin, auth.staff, "CARD_ISSUED", patientId);

    return NextResponse.json({
      patient_id: patientId,
      card_ref: cardRef,
      card_status: "ACTIVE",
      issued_at: nowIso,
      issuer_facility: auth.staff.facility_name,
      qr_payload: cardRef,
      card_history: history ?? [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
