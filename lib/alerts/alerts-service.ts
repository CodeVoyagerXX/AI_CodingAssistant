import type { SupabaseClient } from "@supabase/supabase-js";
import { AIProvidersExhaustedError } from "../ai/fallback";
import { formatSlackAlertText, sendSlackWebhook } from "./slack";

export type AlertType = "feedback" | "outage" | "limit" | "daily_summary";
export type AlertSeverity = "high" | "medium" | "low";

export interface AlertRecord {
  id: number;
  user_id: string | null;
  type: AlertType;
  severity: AlertSeverity | null;
  summary: Record<string, unknown>;
  slack_sent: boolean;
  slack_error: string | null;
  created_at: string;
  resolved: boolean;
}

export interface CreateAlertResult {
  alert: AlertRecord;
  slackSent: boolean;
  slackError: string | null;
}

export interface RetryAlertsResult {
  attempted: number;
  sent: number;
  failed: number;
}

async function deliverAndRecordSlackStatus(
  supabase: SupabaseClient,
  alert: AlertRecord,
): Promise<{ alert: AlertRecord; slackSent: boolean; slackError: string | null }> {
  const text = formatSlackAlertText({
    id: alert.id,
    type: alert.type,
    severity: alert.severity,
    summary: alert.summary,
    createdAt: alert.created_at,
  });

  const delivery = await sendSlackWebhook(text);
  const updatePayload = delivery.ok
    ? { slack_sent: true, slack_error: null }
    : { slack_sent: false, slack_error: delivery.error };

  const { data: updated } = await supabase
    .from("alerts")
    .update(updatePayload)
    .eq("id", alert.id)
    .select("*")
    .maybeSingle();

  return {
    alert: (updated as AlertRecord | null) ?? { ...alert, ...updatePayload },
    slackSent: delivery.ok,
    slackError: delivery.ok ? null : delivery.error,
  };
}

/**
 * Persists an alert to Supabase FIRST (`slack_sent = false`), then attempts Slack
 * delivery without blocking or throwing if Slack is unavailable.
 */
export async function createAndDispatchAlert(params: {
  supabase: SupabaseClient;
  userId: string | null;
  type: AlertType;
  severity: AlertSeverity;
  summary: Record<string, unknown>;
}): Promise<CreateAlertResult> {
  const { data: inserted, error: insertError } = await params.supabase
    .from("alerts")
    .insert({
      user_id: params.userId,
      type: params.type,
      severity: params.severity,
      summary: params.summary,
      slack_sent: false,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    throw new Error(
      `Failed to persist alert: ${insertError?.message ?? "No row returned"}`,
    );
  }

  return deliverAndRecordSlackStatus(params.supabase, inserted as AlertRecord);
}

/**
 * Re-attempts Slack delivery for all pending (`slack_sent = false`) alerts.
 */
export async function retryUnsentAlerts(
  supabase: SupabaseClient,
): Promise<RetryAlertsResult> {
  const { data, error } = await supabase
    .from("alerts")
    .select("*")
    .eq("slack_sent", false)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Failed to fetch unsent alerts: ${error.message}`);
  }

  const pending = (data ?? []) as AlertRecord[];
  let sent = 0;
  let failed = 0;

  for (const alert of pending) {
    const result = await deliverAndRecordSlackStatus(supabase, alert);
    if (result.slackSent) {
      sent += 1;
    } else {
      failed += 1;
    }
  }

  return {
    attempted: pending.length,
    sent,
    failed,
  };
}

export async function isUserAdmin(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    return false;
  }
  return (data as { role?: string } | null)?.role === "admin";
}

export async function listAlerts(
  supabase: SupabaseClient,
): Promise<AlertRecord[]> {
  const { data, error } = await supabase
    .from("alerts")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(`Failed to list alerts: ${error.message}`);
  }
  return (data ?? []) as AlertRecord[];
}

export async function updateAlertResolved(
  supabase: SupabaseClient,
  alertId: number,
  resolved: boolean,
): Promise<AlertRecord> {
  const { data, error } = await supabase
    .from("alerts")
    .update({ resolved })
    .eq("id", alertId)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to update alert: ${error?.message ?? "Alert not found or access denied"}`,
    );
  }
  return data as AlertRecord;
}

/**
 * Records a fixed-text `outage` alert (without calling any AI) when both
 * primary and fallback providers fail. Never throws if alert storage fails.
 */
export async function reportProviderOutageAlert(params: {
  supabase: SupabaseClient;
  userId: string | null;
  source: string;
  error: unknown;
}): Promise<CreateAlertResult | null> {
  const err = params.error;
  const primaryProvider =
    err instanceof AIProvidersExhaustedError ? err.primaryProvider : "gemini";
  const fallbackProvider =
    err instanceof AIProvidersExhaustedError ? err.fallbackProvider : "groq";
  const errorDetails = err instanceof Error ? err.message : String(err);

  try {
    // Deduplicate identical outage alerts within a 5-minute cooldown window.
    const cooldownIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: recentOutage } = await params.supabase
      .from("alerts")
      .select("id")
      .eq("type", "outage")
      .eq("resolved", false)
      .gte("created_at", cooldownIso)
      .contains("summary", { source: params.source })
      .limit(1)
      .maybeSingle();

    if (recentOutage) {
      return null;
    }

    return await createAndDispatchAlert({
      supabase: params.supabase,
      userId: params.userId,
      type: "outage",
      severity: "high",
      summary: {
        title: "Both AI providers failed",
        message:
          "Primary and fallback AI providers are unavailable. User request could not be completed.",
        source: params.source,
        primary_provider: primaryProvider,
        fallback_provider: fallbackProvider,
        error_details: errorDetails.slice(0, 500),
      },
    });
  } catch (alertError) {
    console.error("Failed to record outage alert:", alertError);
    return null;
  }
}
