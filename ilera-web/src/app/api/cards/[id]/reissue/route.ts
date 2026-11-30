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
      return jsonError(403, "ROLE_FORBIDDEN", "Only clerks or facility admins may reissue cards.");
    }

    const { id } = await context.params;
    const oldCardRef = decodeURIComponent(id);
    const admin = createSupabaseAdminClient();

    let patient: PatientDbRow | null = null;
    const { data: directPatient } = await admin
      .from("patients")
      .select("*")
      .eq("card_ref", oldCardRef)
      .maybeSingle<PatientDbRow>();

    if (directPatient) {
      patient = directPatient;
    } else {
      const { data: histRow } = await admin
        .from("card_history")
        .select("patient_id")
        .eq("card_ref", oldCardRef)
        .maybeSingle<{ patient_id: string }>();

      if (histRow) {
        const { data: linked } = await admin
          .from("patients")
          .select("*")
          .eq("patient_id", histRow.patient_id)
          .maybeSingle<PatientDbRow>();
        patient = linked ?? null;
      }
    }

    if (!patient) {
      return jsonError(404, "NOT_FOUND", "We could not find that card.");
    }

    const nowIso = new Date().toISOString();
    const newCardRef = `crd_syn_re_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    // Revoke any previously active or reissued cards in history
    await admin
      .from("card_history")
      .update({ status: "REVOKED", revoked_at: nowIso })
      .eq("patient_id", patient.patient_id)
      .in("status", ["ACTIVE", "REISSUED"]);

    await admin.from("card_history").insert({
      patient_id: patient.patient_id,
      card_ref: newCardRef,
      status: "REISSUED",
      issued_at: nowIso,
      revoked_at: null,
      issuer_facility: auth.staff.facility_name,
    });

    await admin
      .from("patients")
      .update({
        card_ref: newCardRef,
        card_status: "REISSUED",
        issued_at: nowIso,
        issuer_facility: auth.staff.facility_name,
      })
      .eq("patient_id", patient.patient_id);

    const { data: history } = await admin
      .from("card_history")
      .select("card_ref, status, issued_at, revoked_at, issuer_facility")
      .eq("patient_id", patient.patient_id)
      .order("issued_at", { ascending: false })
      .returns<CardHistoryDbRow[]>();

    await recordAuditEvent(admin, auth.staff, "CARD_REISSUED", patient.patient_id);

    return NextResponse.json({
      patient_id: patient.patient_id,
      card_ref: newCardRef,
      card_status: "REISSUED",
      issued_at: nowIso,
      issuer_facility: auth.staff.facility_name,
      qr_payload: newCardRef,
      card_history: history ?? [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
