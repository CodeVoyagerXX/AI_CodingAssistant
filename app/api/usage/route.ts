import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { getTodayUsage } from "@/lib/usage/token-limits";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const usage = await getTodayUsage({
      supabase: auth.supabase,
      userId: auth.user.id,
    });

    return NextResponse.json(usage);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to load usage";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
