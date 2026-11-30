import { NextResponse } from "next/server";
import type { DecisionInput } from "@/types/domain";
import { getAuthenticatedStaff, handleRouteError, jsonError } from "@/lib/supabase/auth";
import {
  mapDecisionRow,
  recordAuditEvent,
  type DecisionDbRow,
} from "@/lib/supabase/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedStaff(request);
    if (!auth) return jsonError(401, "AUTH_MISSING", "Not signed in.");
    if (auth.staff.role !== "CLINICIAN") {
      return jsonError(403, "ROLE_FORBIDDEN", "Only clinicians may record review decisions.");
    }

    const body = (await request.json().catch(() => ({}))) as Partial<DecisionInput>;
    const orderId = body.order_id?.trim() ?? "";
    const outcome = body.outcome;

    if (!orderId || !outcome) {
      return jsonError(422, "VALIDATION_ERROR", "order_id and outcome are required.");
    }

    const idempotencyKey =
      request.headers.get("idempotency-key")?.trim() || `no_key_${orderId}`;
    const admin = createSupabaseAdminClient();

    // 1. Idempotent replay check
    const { data: existingByKey } = await admin
      .from("clinician_decisions")
      .select("*")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle<DecisionDbRow>();

    if (existingByKey) {
      return NextResponse.json(mapDecisionRow(existingByKey), { status: 200 });
    }

    // 2. Duplicate decision for same order check
    const { data: existingByOrder } = await admin
      .from("clinician_decisions")
      .select("*")
      .eq("order_id", orderId)
      .maybeSingle<DecisionDbRow>();

    if (existingByOrder) {
      return jsonError(
        409,
        "ALREADY_DECIDED",
        "A decision has already been recorded for this order.",
        {
          existing_decision: mapDecisionRow(existingByOrder),
        }
      );
    }

    const { data: orderRow } = await admin
      .from("test_orders")
      .select("order_id, patient_id")
      .eq("order_id", orderId)
      .maybeSingle<{ order_id: string; patient_id: string }>();

    if (!orderRow) {
      return jsonError(404, "NOT_FOUND", "We could not find that test order.");
    }

    const decisionId = `dec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const decidedAt = new Date().toISOString();

    const { data: inserted, error } = await admin
      .from("clinician_decisions")
      .insert({
        decision_id: decisionId,
        idempotency_key: idempotencyKey,
        order_id: orderId,
        patient_id: orderRow.patient_id,
        result_id: body.result_id?.trim() || null,
        outcome,
        reason: body.reason?.trim() || null,
        otherwise_planned:
          typeof body.otherwise_planned === "boolean" ? body.otherwise_planned : null,
        repeat_order_performed:
          typeof body.repeat_order_performed === "boolean" ? body.repeat_order_performed : null,
        decided_at: decidedAt,
        actor_id: auth.staff.staff_id,
        facility_id: auth.staff.facility_id,
      })
      .select("*")
      .single<DecisionDbRow>();

    if (error || !inserted) {
      // Handle race condition on unique idempotency_key or order_id
      if (error?.code === "23505") {
        const { data: racedKey } = await admin
          .from("clinician_decisions")
          .select("*")
          .eq("idempotency_key", idempotencyKey)
          .maybeSingle<DecisionDbRow>();
        if (racedKey) {
          return NextResponse.json(mapDecisionRow(racedKey), { status: 200 });
        }
        const { data: racedOrder } = await admin
          .from("clinician_decisions")
          .select("*")
          .eq("order_id", orderId)
          .maybeSingle<DecisionDbRow>();
        if (racedOrder) {
          return jsonError(
            409,
            "ALREADY_DECIDED",
            "A decision has already been recorded for this order.",
            { existing_decision: mapDecisionRow(racedOrder) }
          );
        }
      }
      return jsonError(500, "DB_ERROR", "Could not record clinician decision.");
    }

    await recordAuditEvent(admin, auth.staff, `DECISION_${outcome}`, orderRow.patient_id);
    return NextResponse.json(mapDecisionRow(inserted), { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
