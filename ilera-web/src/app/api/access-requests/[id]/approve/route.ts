import { NextResponse } from "next/server";
import { handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  mapGrantRow,
  recordAuditEvent,
  type AccessGrantDbRow,
} from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const reqId = decodeURIComponent(id);
    const admin = createSupabaseAdminClient();

    const { data: byGrantId } = await admin
      .from("access_grants")
      .select("*")
      .eq("grant_id", reqId)
      .maybeSingle<AccessGrantDbRow>();

    const grant =
      byGrantId ??
      (
        await admin
          .from("access_grants")
          .select("*")
          .eq("request_id", reqId)
          .maybeSingle<AccessGrantDbRow>()
      ).data;

    if (!grant) {
      return jsonError(404, "NOT_FOUND", "We could not find that access request.");
    }

    const body = (await request.json().catch(() => ({}))) as {
      otp_code?: string;
      duration_minutes?: number;
    };

    if (
      body.otp_code &&
      grant.simulated_otp &&
      body.otp_code.trim() !== grant.simulated_otp
    ) {
      return jsonError(
        422,
        "VALIDATION_ERROR",
        "The 6-digit code does not match. Ask the patient to confirm the code.",
        {
          field_errors: { otp_code: "Code does not match." },
        }
      );
    }

    const durationMins =
      typeof body.duration_minutes === "number" && body.duration_minutes > 0
        ? Math.min(60, body.duration_minutes)
        : 10;
    const now = Date.now();
    const expiresAt = new Date(now + durationMins * 60_000).toISOString();

    const { data: updated, error } = await admin
      .from("access_grants")
      .update({
        status: "APPROVED",
        expires_at: expiresAt,
      })
      .eq("grant_id", grant.grant_id)
      .select("*")
      .single<AccessGrantDbRow>();

    if (error || !updated) {
      return jsonError(500, "DB_ERROR", "Could not approve access request.");
    }

    await recordAuditEvent(
      admin,
      {
        staff_id: grant.actor_id,
        name: grant.actor_name,
        role: grant.actor_role,
        facility_name: grant.facility_name,
      },
      "ACCESS_APPROVED",
      grant.patient_id
    );

    return NextResponse.json(mapGrantRow(updated));
  } catch (err) {
    return handleRouteError(err);
  }
}
