import { NextResponse } from "next/server";
import type { Role, Staff } from "@/types/domain";
import { SupabaseConfigurationError } from "./config";
import { createSupabaseAdminClient, createSupabaseServerClient } from "./server";

export interface AuthenticatedContext {
  staff: Staff;
  authUserId: string;
  accessToken?: string;
}

interface StaffProfileRow {
  staff_id: string;
  auth_user_id: string | null;
  name: string;
  email: string;
  role: Role;
  facility_id: string;
  facilities:
    | { name: string }
    | Array<{ name: string }>
    | null;
}

function extractFacilityName(facilities: StaffProfileRow["facilities"]): string {
  if (!facilities) return "Unknown facility";
  if (Array.isArray(facilities)) {
    return facilities[0]?.name ?? "Unknown facility";
  }
  return facilities.name;
}

export async function resolveStaffByAuthUser(
  authUserId: string,
  email: string | undefined
): Promise<Staff | null> {
  const admin = createSupabaseAdminClient();

  const { data: byAuthId } = await admin
    .from("staff_profiles")
    .select("staff_id, auth_user_id, name, email, role, facility_id, facilities(name)")
    .eq("auth_user_id", authUserId)
    .maybeSingle<StaffProfileRow>();

  if (byAuthId) {
    return {
      staff_id: byAuthId.staff_id,
      name: byAuthId.name,
      email: byAuthId.email,
      role: byAuthId.role,
      facility_id: byAuthId.facility_id,
      facility_name: extractFacilityName(byAuthId.facilities),
    };
  }

  if (!email) return null;

  // Auto-link pre-seeded staff profile by email on first sign-in if auth_user_id is unset.
  const { data: byEmail } = await admin
    .from("staff_profiles")
    .select("staff_id, auth_user_id, name, email, role, facility_id, facilities(name)")
    .ilike("email", email.trim())
    .maybeSingle<StaffProfileRow>();

  if (!byEmail) return null;

  if (!byEmail.auth_user_id) {
    await admin
      .from("staff_profiles")
      .update({ auth_user_id: authUserId })
      .eq("staff_id", byEmail.staff_id);
  }

  return {
    staff_id: byEmail.staff_id,
    name: byEmail.name,
    email: byEmail.email,
    role: byEmail.role,
    facility_id: byEmail.facility_id,
    facility_name: extractFacilityName(byEmail.facilities),
  };
}

/**
 * Authenticates the current staff caller via either:
 * 1) Authorization: Bearer <supabase_jwt> header, OR
 * 2) HttpOnly Supabase SSR session cookie.
 */
export async function getAuthenticatedStaff(
  request?: Request
): Promise<AuthenticatedContext | null> {
  const authHeader = request?.headers.get("authorization") ?? "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (bearerToken) {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.auth.getUser(bearerToken);
    if (!error && data.user) {
      const staff = await resolveStaffByAuthUser(data.user.id, data.user.email);
      if (staff) {
        return { staff, authUserId: data.user.id, accessToken: bearerToken };
      }
    }
  }

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return null;
  }

  const staff = await resolveStaffByAuthUser(userData.user.id, userData.user.email);
  if (!staff) return null;

  const { data: sessionData } = await supabase.auth.getSession();
  return {
    staff,
    authUserId: userData.user.id,
    accessToken: sessionData.session?.access_token,
  };
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>
): NextResponse {
  return NextResponse.json(
    {
      code,
      message,
      ...(extra ?? {}),
    },
    { status }
  );
}

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof SupabaseConfigurationError) {
    return jsonError(503, err.code, err.message);
  }
  return jsonError(
    503,
    "SERVICE_UNAVAILABLE",
    "Service is currently unavailable. Proceed with the manual clinical workflow."
  );
}
