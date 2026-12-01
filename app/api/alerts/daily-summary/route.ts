import { isUserAdmin } from "@/lib/alerts/alerts-service";
import { runDailySummary } from "@/lib/alerts/daily-summary";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export async function POST() {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const admin = await isUserAdmin(auth.supabase, auth.user.id);
    if (!admin) {
      return NextResponse.json(
        { error: "Admin role required to trigger daily summaries." },
        { status: 403 },
      );
    }

    const result = await runDailySummary({
      supabase: auth.supabase,
      userId: auth.user.id,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    console.error("POST /api/alerts/daily-summary error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to run daily summary";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
