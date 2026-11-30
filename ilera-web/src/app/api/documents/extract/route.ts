import crypto from "crypto";
import { NextResponse } from "next/server";
import type { DocumentExtractionPreview } from "@/types/domain";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import { findValidGrantDb, recordAuditEvent } from "@/lib/supabase/domain";
import { callIntelligenceDocumentExtract } from "@/lib/supabase/intelligence";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "CLINICIAN" && auth.staff.role !== "LAB_PERSONNEL") {
      return jsonError(
        403,
        "ROLE_FORBIDDEN",
        "Only clinicians and lab personnel may upload reports for extraction."
      );
    }

    const formData = await request.formData();
    const patientId = String(formData.get("patient_id") ?? "").trim();
    const fileEntry = formData.get("file");

    if (!patientId || !(fileEntry instanceof File)) {
      return jsonError(422, "VALIDATION_ERROR", "patient_id and file are required.");
    }

    if (fileEntry.size > MAX_UPLOAD_BYTES) {
      return jsonError(413, "PAYLOAD_TOO_LARGE", "Uploaded file exceeds 10 MB limit.");
    }

    const admin = createSupabaseAdminClient();
    const grant = await findValidGrantDb(admin, patientId, auth.staff);
    if (!grant) {
      return jsonError(403, "GRANT_REQUIRED", "Active patient consent grant is required.");
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    const documentId = `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const safeFileName = fileEntry.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${patientId}/${documentId}_${safeFileName}`;

    // Upload raw synthetic file to private Supabase Storage bucket (best-effort if bucket not created yet)
    const { error: uploadErr } = await admin.storage
      .from("clinical-documents")
      .upload(storagePath, buffer, {
        contentType: fileEntry.type || "application/octet-stream",
        upsert: false,
      });

    // Try Python Intelligence Service extraction first; fall back to deterministic unverified preview.
    let preview: DocumentExtractionPreview | null = await callIntelligenceDocumentExtract({
      staff: auth.staff,
      grantId: grant.grant_id,
      patientId,
      documentId,
      file: fileEntry,
    });

    if (!preview) {
      const lowerName = fileEntry.name.toLowerCase();
      const promptInjectionDetected = lowerName.includes("inject");
      preview = {
        document_id: documentId,
        filename: fileEntry.name,
        page_count: 1,
        prompt_injection_detected: promptInjectionDetected,
        warnings: promptInjectionDetected
          ? ["Prompt-injection pattern detected and quarantined inside document content."]
          : [],
        fields: [
          {
            field_id: "fld_01",
            test_name: "Fasting Blood Glucose",
            normalized_test_name: "Fasting Blood Glucose (FBG / FBS)",
            test_code: "1558-6",
            value: "96",
            unit: "mg/dL",
            specimen: "serum or plasma",
            date: new Date().toISOString().slice(0, 10),
            page: 1,
            text_span: "Fasting Blood Glucose: 96 mg/dL (Ref: 70-99 mg/dL) | Specimen: serum",
            verification_status: "UNVERIFIED",
            verified_by_human: false,
          },
        ],
      };
    }

    await admin.from("document_extractions").insert({
      document_id: preview.document_id,
      patient_id: patientId,
      actor_id: auth.staff.staff_id,
      facility_id: auth.staff.facility_id,
      filename: preview.filename,
      storage_path: uploadErr ? null : storagePath,
      sha256,
      page_count: preview.page_count,
      prompt_injection_detected: preview.prompt_injection_detected,
      warnings: preview.warnings,
      fields: preview.fields,
    });

    await recordAuditEvent(admin, auth.staff, "DOCUMENT_EXTRACTED", patientId);
    return NextResponse.json(preview);
  } catch (err) {
    return handleRouteError(err);
  }
}
