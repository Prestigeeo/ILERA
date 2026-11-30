import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  findValidGrantDb,
  mapResultRow,
  recordAuditEvent,
  type DiagnosticResultDbRow,
  type PatientDbRow,
} from "@/lib/supabase/domain";
import { callIntelligenceSummary } from "@/lib/supabase/intelligence";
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

    // Strict server-side authorization enforcement (PRD FR-04 & FR-07)
    const grant = await findValidGrantDb(admin, patientId, auth.staff);
    if (!grant) {
      return jsonError(403, "GRANT_REQUIRED", "Active patient consent grant is required.");
    }

    // Registration clerks can NEVER receive clinical results.
    if (auth.staff.role === "REGISTRATION_CLERK") {
      if (!grant.scope.includes("DEMOGRAPHICS")) {
        return jsonError(403, "INSUFFICIENT_SCOPE", "Demographics scope is required.");
      }
      await recordAuditEvent(admin, auth.staff, "DEMOGRAPHICS_VIEWED", patientId);
      return NextResponse.json({
        patient_id: patient.patient_id,
        demographics: {
          name: patient.name,
          dob: patient.dob,
          sex: patient.sex ?? undefined,
          phone: patient.phone ?? undefined,
          address: patient.address ?? undefined,
        },
        results: [],
      });
    }

    if (!grant.scope.includes("DIAGNOSTIC_RESULTS")) {
      return jsonError(403, "INSUFFICIENT_SCOPE", "Diagnostic results scope is required.");
    }

    const { data: resultRows } = await admin
      .from("diagnostic_results")
      .select("*")
      .eq("patient_id", patientId)
      .order("date", { ascending: false })
      .returns<DiagnosticResultDbRow[]>();

    const results = (resultRows ?? []).map(mapResultRow);
    await recordAuditEvent(admin, auth.staff, "CLINICAL_HISTORY_VIEWED", patientId);

    // Try optional Python Intelligence Service first; fall back to deterministic evidence-grounded items.
    const intelligenceSummary =
      auth.staff.role === "CLINICIAN"
        ? await callIntelligenceSummary({
            staff: auth.staff,
            grantId: grant.grant_id,
            patientId,
            results,
          })
        : null;

    const summaryItems =
      intelligenceSummary?.summary_items ??
      results.map((r) => ({
        category: "diagnostic_result",
        statement: `${r.display_name}: ${r.value ?? "Value not recorded"}${r.unit ? ` ${r.unit}` : ""} (${r.source})`,
        recorded_date: r.date,
        verification_status: r.verification_status,
        evidence_refs: [r.result_id],
      }));

    return NextResponse.json({
      patient_id: patient.patient_id,
      demographics: {
        name: patient.name,
        dob: patient.dob,
        sex: patient.sex ?? undefined,
        phone: patient.phone ?? undefined,
        address: patient.address ?? undefined,
      },
      results,
      summary_items: summaryItems,
      missing_information: intelligenceSummary?.missing_information ?? [
        "Allergies: Unknown (no authorized allergy records provided).",
        "Current medications: Unknown (no authorized medication records provided).",
      ],
      conflicting_information: intelligenceSummary?.conflicting_information ?? [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
