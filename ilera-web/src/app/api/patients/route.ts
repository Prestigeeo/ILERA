import { NextResponse } from "next/server";
import { maskPatientId } from "@/lib/format/ids";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  mapPatientRow,
  recordAuditEvent,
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
      return jsonError(403, "ROLE_FORBIDDEN", "Only registration clerks or admins may enroll patients.");
    }

    const body = (await request.json().catch(() => ({}))) as {
      name?: string;
      dob?: string;
      sex?: string;
      phone?: string;
      address?: string;
      next_of_kin?: string;
      override_duplicate?: boolean;
      duplicate_override_reason?: string;
    };

    const name = body.name?.trim() ?? "";
    const dob = body.dob?.trim() ?? "";

    if (!name || !dob) {
      return jsonError(422, "VALIDATION_ERROR", "Check the highlighted form fields.", {
        field_errors: {
          name: !name ? "Enter the patient's full name." : "",
          dob: !dob ? "Enter date of birth." : "",
        },
      });
    }

    const admin = createSupabaseAdminClient();

    // Duplicate detection check (name similarity OR exact dob + phone)
    const { data: allCandidates } = await admin
      .from("patients")
      .select("patient_id, name, dob, phone")
      .returns<Array<{ patient_id: string; name: string; dob: string; phone: string | null }>>();

    const lowerName = name.toLowerCase();
    const duplicates = (allCandidates ?? []).filter(
      (p) =>
        p.name.toLowerCase().includes(lowerName) ||
        (p.dob === dob && Boolean(body.phone?.trim()) && p.phone === body.phone?.trim())
    );

    if (duplicates.length > 0 && !body.override_duplicate) {
      return jsonError(409, "DUPLICATE_PATIENT", "This patient may already be enrolled.", {
        duplicates: duplicates.map((d) => ({
          patient_id: d.patient_id,
          masked_id: maskPatientId(d.patient_id),
          name: d.name,
          dob: d.dob,
        })),
      });
    }

    const randomPart1 = String(Math.floor(1000 + Math.random() * 9000));
    const randomPart2 = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, "X");
    const patientId = `ILR-${randomPart1}-${randomPart2}`;
    const nowIso = new Date().toISOString();

    const { data: inserted, error } = await admin
      .from("patients")
      .insert({
        patient_id: patientId,
        name,
        dob,
        sex: body.sex?.trim() || null,
        phone: body.phone?.trim() || null,
        address: body.address?.trim() || null,
        next_of_kin: body.next_of_kin?.trim() || null,
        card_ref: "",
        card_status: "ACTIVE",
        issued_at: nowIso,
        issuer_facility: auth.staff.facility_name,
      })
      .select("*")
      .single<PatientDbRow>();

    if (error || !inserted) {
      return jsonError(500, "DB_ERROR", "Could not save patient record.");
    }

    await recordAuditEvent(admin, auth.staff, "PATIENT_ENROLLED", inserted.patient_id);
    return NextResponse.json(mapPatientRow(inserted, []), { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
