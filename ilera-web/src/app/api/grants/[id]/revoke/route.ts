import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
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
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");

    const { id } = await context.params;
    const grantId = decodeURIComponent(id);
    const admin = createSupabaseAdminClient();

    const { data: grant } = await admin
      .from("access_grants")
      .select("*")
      .eq("grant_id", grantId)
      .maybeSingle<AccessGrantDbRow>();

    if (!grant) {
      return jsonError(404, "NOT_FOUND", "We could not find that grant.");
    }

    const { data: updated, error } = await admin
      .from("access_grants")
      .update({ status: "REVOKED" })
      .eq("grant_id", grantId)
      .select("*")
      .single<AccessGrantDbRow>();

    if (error || !updated) {
      return jsonError(500, "DB_ERROR", "Could not revoke grant.");
    }

    await recordAuditEvent(admin, auth.staff, "ACCESS_REVOKED", grant.patient_id);
    return NextResponse.json(mapGrantRow(updated));
  } catch (err) {
    return handleRouteError(err);
  }
}
