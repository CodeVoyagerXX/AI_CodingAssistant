import { isUserAdmin } from "@/lib/alerts/alerts-service";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const isAdmin = await isUserAdmin(auth.supabase, auth.user.id);

    return NextResponse.json({
      id: auth.user.id,
      email: auth.user.email ?? null,
      role: isAdmin ? "admin" : "user",
      isAdmin,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to load profile";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
