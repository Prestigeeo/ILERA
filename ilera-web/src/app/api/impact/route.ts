import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import { computeImpactFromDb } from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "CLINICIAN" && auth.staff.role !== "FACILITY_ADMIN") {
      return jsonError(
        403,
        "ROLE_FORBIDDEN",
        "Only clinicians and facility admins may view impact metrics."
      );
    }

    const admin = createSupabaseAdminClient();
    const impact = await computeImpactFromDb(admin);
    return NextResponse.json(impact);
  } catch (err) {
    return handleRouteError(err);
  }
}
