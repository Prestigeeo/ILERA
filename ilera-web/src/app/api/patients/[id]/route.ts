import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  mapPatientRow,
  type CardHistoryDbRow,
  type PatientDbRow,
} from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");

    const { id } = await context.params;
    const patientId = decodeURIComponent(id);
    const admin = createSupabaseAdminClient();

    const { data: patient } = await admin
      .from("patients")
      .select("*")
      .eq("patient_id", patientId)
      .maybeSingle<PatientDbRow>();

    if (!patient) {
      return jsonError(404, "NOT_FOUND", "We could not find that patient.");
    }

    const { data: history } = await admin
      .from("card_history")
      .select("card_ref, status, issued_at, revoked_at, issuer_facility")
      .eq("patient_id", patientId)
      .order("issued_at", { ascending: false })
      .returns<CardHistoryDbRow[]>();

    return NextResponse.json(mapPatientRow(patient, history ?? []));
  } catch (err) {
    return handleRouteError(err);
  }
}
