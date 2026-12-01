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

    const [alerts, isAdmin] = await Promise.all([
      listAlerts(auth.supabase),
      isUserAdmin(auth.supabase, auth.user.id),
    ]);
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
