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
  _request: Request,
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

    const { data: updated, error } = await admin
      .from("access_grants")
      .update({
        status: "DENIED",
        expires_at: null,
      })
      .eq("grant_id", grant.grant_id)
      .select("*")
      .single<AccessGrantDbRow>();

    if (error || !updated) {
      return jsonError(500, "DB_ERROR", "Could not deny access request.");
    }

    await recordAuditEvent(
      admin,
      {
        staff_id: grant.actor_id,
        name: grant.actor_name,
        role: grant.actor_role,
        facility_name: grant.facility_name,
      },
      "ACCESS_DENIED",
      grant.patient_id
    );

    return NextResponse.json(mapGrantRow(updated));
  } catch (err) {
    return handleRouteError(err);
  }
}
