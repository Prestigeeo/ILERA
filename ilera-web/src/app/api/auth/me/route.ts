import { NextResponse } from "next/server";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) {
      return jsonError(401, "AUTH_MISSING", "Not signed in.");
    }
    return NextResponse.json({
      staff: auth.staff,
      ...(auth.accessToken ? { token: auth.accessToken } : {}),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
