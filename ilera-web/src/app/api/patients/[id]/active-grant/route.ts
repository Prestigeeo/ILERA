import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import { findValidGrantDb } from "@/lib/supabase/domain";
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

    const grant = await findValidGrantDb(admin, patientId, auth.staff);
    if (!grant) {
      return NextResponse.json(null);
    }

    return NextResponse.json({
      ...grant,
      server_time: new Date().toISOString(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
