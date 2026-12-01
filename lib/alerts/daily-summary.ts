import type { SupabaseClient } from "@supabase/supabase-js";
import { NO_CONTEXT_ANSWER } from "../documents/rag";
import {
  createAndDispatchAlert,
  retryUnsentAlerts,
  type AlertRecord,
  type RetryAlertsResult,
} from "./alerts-service";

export interface DailySummaryMetrics {
  window_start: string;
  window_end: string;
  total_chats: number;
  feedback_count: number;
  idk_count: number;
  outage_count: number;
  limit_count: number;
  tokens_used: number;
  request_count: number;
  retried_attempted: number;
  retried_sent: number;
  retried_failed: number;
}

export interface RunDailySummaryResult {
  retry: RetryAlertsResult;
  metrics: DailySummaryMetrics;
  alert: AlertRecord;
  slackSent: boolean;
  slackError: string | null;
}

/**
 * Re-attempts all unsent alerts, aggregates 24-hour metrics across chats,
 * messages, alerts, and daily_usage, persists a `daily_summary` alert, and
 * posts the summary to Slack (severity = 'low', no @here).
 */
export async function runDailySummary(params: {
  supabase: SupabaseClient;
  userId: string | null;
}): Promise<RunDailySummaryResult> {
  const { supabase, userId } = params;

  // 1. Retry pending alerts first before sending today's summary.
  const retry = await retryUnsentAlerts(supabase);

  const now = new Date();
  const sinceDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const sinceIso = sinceDate.toISOString();
  const sinceDay = sinceIso.slice(0, 10);

  const [chatsRes, idkRes, alertsRes, usageRes] = await Promise.all([
    supabase
      .from("chats")
      .select("id", { count: "exact", head: true })
      .gte("created_at", sinceIso),
    supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("role", "assistant")
      .gte("created_at", sinceIso)
      .ilike("content", `%${NO_CONTEXT_ANSWER.slice(0, 48)}%`),
    supabase
      .from("alerts")
      .select("type")
      .gte("created_at", sinceIso),
    supabase
      .from("daily_usage")
      .select("tokens_used, request_count")
      .gte("usage_date", sinceDay),
  ]);

  const alertRows = (alertsRes.data ?? []) as Array<{ type: string }>;
  const feedbackCount = alertRows.filter((a) => a.type === "feedback").length;
  const outageCount = alertRows.filter((a) => a.type === "outage").length;
  const limitCount = alertRows.filter((a) => a.type === "limit").length;

  const usageRows = (usageRes.data ?? []) as Array<{
    tokens_used: number;
    request_count: number;
  }>;
  const tokensUsed = usageRows.reduce(
    (sum, r) => sum + (r.tokens_used ?? 0),
    0,
  );
  const requestCount = usageRows.reduce(
    (sum, r) => sum + (r.request_count ?? 0),
    0,
  );

  const metrics: DailySummaryMetrics = {
    window_start: sinceIso,
    window_end: now.toISOString(),
    total_chats: chatsRes.count ?? 0,
    feedback_count: feedbackCount,
    idk_count: idkRes.count ?? 0,
    outage_count: outageCount,
    limit_count: limitCount,
    tokens_used: tokensUsed,
    request_count: requestCount,
    retried_attempted: retry.attempted,
    retried_sent: retry.sent,
    retried_failed: retry.failed,
  };

  const dispatched = await createAndDispatchAlert({
    supabase,
    userId,
    type: "daily_summary",
    severity: "low",
    summary: {
      title: "Daily summary (last 24h)",
      ...metrics,
    },
  });

  return {
    retry,
    metrics,
    alert: dispatched.alert,
    slackSent: dispatched.slackSent,
    slackError: dispatched.slackError,
  };
}
