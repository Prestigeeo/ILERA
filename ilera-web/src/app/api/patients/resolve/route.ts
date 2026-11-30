import { NextResponse } from "next/server";
import { calculateAgeBand } from "@/lib/format/date";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  recordAuditEvent,
  type CardHistoryDbRow,
  type PatientDbRow,
} from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");

    const url = new URL(request.url);
    const cardRef = url.searchParams.get("card_ref")?.trim();
    const healthId = url.searchParams.get("health_id")?.trim().toUpperCase();

    if (!cardRef && !healthId) {
      return jsonError(404, "NOT_FOUND", "Card not recognised. Try manual ID entry.");
    }

    const admin = createSupabaseAdminClient();
    let patient: PatientDbRow | null = null;
    let resolvedCardRef = "";
    let resolvedCardStatus: PatientDbRow["card_status"] = "ACTIVE";

    if (cardRef) {
      const { data: directMatch } = await admin
        .from("patients")
        .select("*")
        .eq("card_ref", cardRef)
        .maybeSingle<PatientDbRow>();

      if (directMatch) {
        patient = directMatch;
        resolvedCardRef = directMatch.card_ref;
        resolvedCardStatus = directMatch.card_status;
      } else {
        const { data: historicMatch } = await admin
          .from("card_history")
          .select("patient_id, card_ref, status, issued_at, revoked_at, issuer_facility")
          .eq("card_ref", cardRef)
          .maybeSingle<CardHistoryDbRow & { patient_id: string }>();

        if (historicMatch) {
          const { data: linkedPatient } = await admin
            .from("patients")
            .select("*")
            .eq("patient_id", historicMatch.patient_id)
            .maybeSingle<PatientDbRow>();

          if (linkedPatient) {
            patient = linkedPatient;
            resolvedCardRef = historicMatch.card_ref;
            resolvedCardStatus = historicMatch.status;
          }
        }
      }
    } else if (healthId) {
      const { data: idMatch } = await admin
        .from("patients")
        .select("*")
        .ilike("patient_id", healthId)
        .maybeSingle<PatientDbRow>();

      if (idMatch) {
        patient = idMatch;
        resolvedCardRef = idMatch.card_ref || "unissued";
        resolvedCardStatus = idMatch.card_status;
      }
    }

    if (!patient) {
      return jsonError(404, "NOT_FOUND", "Card not recognised. Try manual ID entry.");
    }

    await recordAuditEvent(
      admin,
      auth.staff,
      cardRef ? "CARD_SCANNED" : "HEALTH_ID_LOOKUP",
      patient.patient_id
    );

    return NextResponse.json({
      patient_id: patient.patient_id,
      name: patient.name,
      age_band: calculateAgeBand(patient.dob),
      card_ref: resolvedCardRef,
      card_status: resolvedCardStatus,
      issuer_facility:
        patient.issuer_facility ?? "Hospital A — Ikeja Community Health Center (Synthetic)",
      issued_at: patient.issued_at,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
