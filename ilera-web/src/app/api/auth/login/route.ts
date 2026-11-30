import { NextResponse } from "next/server";
import { handleRouteError, jsonError, resolveStaffByAuthUser } from "@/lib/supabase/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      email?: string;
      password?: string;
    };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";

    if (!email || !password) {
      return jsonError(401, "INVALID_CREDENTIALS", "Check your email or password.");
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user || !data.session) {
      return jsonError(401, "INVALID_CREDENTIALS", "Check your email or password.");
    }

    const staff = await resolveStaffByAuthUser(data.user.id, data.user.email);
    if (!staff) {
      await supabase.auth.signOut();
      return jsonError(
        403,
        "STAFF_PROFILE_MISSING",
        "Your account is not linked to an active ILERA staff profile."
      );
    }

    return NextResponse.json({
      staff,
      token: data.session.access_token,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
