import { isUserAdmin } from "@/lib/alerts/alerts-service";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export interface AdminUserSummary {
  id: string;
  email: string | null;
  role: string;
  createdAt: string;
  projectsCount: number;
  chatsCount: number;
  tokensUsedToday: number;
  requestCountToday: number;
}

export interface AdminOverviewStats {
  totalUsers: number;
  activeUsers24h: number;
  totalProjects: number;
  totalDocuments: number;
  totalChunks: number;
  totalChats: number;
  totalMessages: number;
  totalTokensUsed: number;
  totalRequests: number;
  geminiRequests: number;
  groqRequests: number;
  geminiFailures: number;
  groqFailures: number;
  feedbackReports: number;
  outageAlerts: number;
  limitAlerts: number;
  unresolvedAlerts: number;
  resolvedAlerts: number;
  pendingSlackAlerts: number;
  users?: AdminUserSummary[];
}

export async function GET() {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const admin = await isUserAdmin(auth.supabase, auth.user.id);
    if (!admin) {
      return NextResponse.json(
        { error: "Admin role required" },
        { status: 403 },
      );
    }

    const { data, error } = await auth.supabase.rpc(
      "get_admin_dashboard_stats",
    );

    if (error) {
      const missingRpc =
        error.code === "PGRST202" ||
        /could not find the function/i.test(error.message ?? "");

      if (missingRpc) {
        return NextResponse.json({
          stats: null,
          migrationRequired: true,
          message:
            "Run supabase/audit_fixes.sql in Supabase SQL Editor to enable full cross-user Admin analytics.",
        });
      }

      throw new Error(`Failed to load admin overview: ${error.message}`);
    }

    return NextResponse.json({
      stats: data as AdminOverviewStats,
      migrationRequired: false,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to load admin overview";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
