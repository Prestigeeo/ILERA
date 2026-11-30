import { NextResponse } from "next/server";
import { handleRouteError, jsonError } from "@/lib/supabase/auth";
import { mapGrantRow, type AccessGrantDbRow } from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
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

    if (
      grant.status === "APPROVED" &&
      grant.expires_at &&
      new Date(grant.expires_at).getTime() <= Date.now()
    ) {
      await admin
        .from("access_grants")
        .update({ status: "EXPIRED" })
        .eq("grant_id", grant.grant_id);
      grant.status = "EXPIRED";
    }

    return NextResponse.json(mapGrantRow(grant));
  } catch (err) {
    return handleRouteError(err);
  }
}
