import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { checkIntelligenceHealth } from "@/lib/supabase/intelligence";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const configured = isSupabaseConfigured();
  const intelligence = await checkIntelligenceHealth();

  if (!configured) {
    return NextResponse.json(
      {
        status: "degraded",
        supabase: "not_configured",
        intelligence,
        message:
          "Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
      },
      { status: 503 }
    );
  }

  try {
    const admin = createSupabaseAdminClient();
    const { count, error } = await admin
      .from("facilities")
      .select("facility_id", { count: "exact", head: true });

    if (error) {
      return NextResponse.json(
        {
          status: "degraded",
          supabase: "schema_missing_or_error",
          intelligence,
          detail: error.message,
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      status: "ok",
      supabase: "connected",
      facilities_seeded: count ?? 0,
      intelligence,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      {
        status: "degraded",
        supabase: "unreachable",
        intelligence,
      },
      { status: 503 }
    );
  }
}
