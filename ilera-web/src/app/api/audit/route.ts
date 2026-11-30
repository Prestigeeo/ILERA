import { NextResponse } from "next/server";
import type { AuditEvent } from "@/types/domain";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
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
        "Only clinicians and facility admins may view the audit trail."
      );
    }

    const url = new URL(request.url);
    const action = url.searchParams.get("action")?.trim();
    const actor = url.searchParams.get("actor")?.trim();
    const from = url.searchParams.get("from")?.trim();
    const to = url.searchParams.get("to")?.trim();

    const admin = createSupabaseAdminClient();
    let query = admin
      .from("audit_events")
      .select(
        "event_id, timestamp, actor_id, actor_name, actor_role, facility_name, action, target_patient_masked"
      )
      .order("timestamp", { ascending: false })
      .limit(200);

    if (action) {
      query = query.ilike("action", `%${action}%`);
    }
    if (actor) {
      query = query.ilike("actor_name", `%${actor}%`);
    }
    if (from) {
      const fromDate = new Date(from);
      if (!Number.isNaN(fromDate.getTime())) {
        query = query.gte("timestamp", fromDate.toISOString());
      }
    }
    if (to) {
      const toDate = new Date(`${to}T23:59:59.999Z`);
      if (!Number.isNaN(toDate.getTime())) {
        query = query.lte("timestamp", toDate.toISOString());
      }
    }

    const { data, error } = await query.returns<AuditEvent[]>();
    if (error) {
      return jsonError(500, "DB_ERROR", "Could not fetch audit trail.");
    }

    return NextResponse.json({ events: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}
