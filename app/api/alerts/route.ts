import {
  isUserAdmin,
  listAlerts,
  retryUnsentAlerts,
} from "@/lib/alerts/alerts-service";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const isAdmin = await isUserAdmin(auth.supabase, auth.user.id);
    if (!isAdmin) {
      return NextResponse.json(
        { error: "Admin role required to view alerts" },
        { status: 403 },
      );
    }

    const alerts = await listAlerts(auth.supabase);
    return NextResponse.json({ alerts, isAdmin });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to list alerts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const isAdmin = await isUserAdmin(auth.supabase, auth.user.id);
    if (!isAdmin) {
      return NextResponse.json(
        { error: "Admin role required to manage alerts" },
        { status: 403 },
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: unknown;
    };

    if (body.action === "retry") {
      const result = await retryUnsentAlerts(auth.supabase);
      return NextResponse.json(result);
    }

    return NextResponse.json(
      { error: "Unsupported alerts action" },
      { status: 400 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to process alert action";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
