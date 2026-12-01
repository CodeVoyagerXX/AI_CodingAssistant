import {
  isUserAdmin,
  updateAlertResolved,
} from "@/lib/alerts/alerts-service";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ alertId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const admin = await isUserAdmin(auth.supabase, auth.user.id);
    if (!admin) {
      return NextResponse.json(
        {
          error:
            "Admin role required to resolve alerts. Update public.profiles set role = 'admin' for your account.",
        },
        { status: 403 },
      );
    }

    const { alertId: rawId } = await params;
    const alertId = Number(rawId);
    if (!Number.isInteger(alertId) || alertId <= 0) {
      return NextResponse.json({ error: "Invalid alertId" }, { status: 400 });
    }

    const body = (await request.json()) as { resolved?: unknown };
    if (typeof body.resolved !== "boolean") {
      return NextResponse.json(
        { error: "resolved boolean is required" },
        { status: 400 },
      );
    }

    const alert = await updateAlertResolved(
      auth.supabase,
      alertId,
      body.resolved,
    );
    return NextResponse.json({ alert });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to update alert";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
