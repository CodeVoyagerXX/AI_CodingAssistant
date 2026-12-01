import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

interface AlertRow {
  id: number;
  type: "feedback" | "outage" | "limit" | "daily_summary";
  severity: "high" | "medium" | "low" | null;
  summary: Record<string, unknown>;
  created_at: string;
}

const NO_CONTEXT_PREFIX =
  "I couldn't find this information in the project's documentation";

function truncateForSlack(value: string, maxLength = 500): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength)}...`;
}

function formatAlertText(alert: AlertRow): string {
  const severity = (alert.severity ?? "medium").toLowerCase();
  const severityLabel =
    severity.charAt(0).toUpperCase() + severity.slice(1);
  const mention = severity === "high" ? " <!here>" : "";

  if (alert.type === "daily_summary") {
    return [
      "*DevAssist Daily Summary* (last 24h)",
      `• *Total chats*: ${alert.summary.total_chats ?? 0}`,
      `• *Feedback reports (thumbs down)*: ${alert.summary.feedback_count ?? 0}`,
      `• *"I don't know" answers*: ${alert.summary.idk_count ?? 0}`,
      `• *Provider outages*: ${alert.summary.outage_count ?? 0}`,
      `• *Limit alerts*: ${alert.summary.limit_count ?? 0}`,
      `• *Tokens used*: ${alert.summary.tokens_used ?? 0} (${alert.summary.request_count ?? 0} requests)`,
      `• *Pending alerts retried*: ${alert.summary.retried_sent ?? 0}/${alert.summary.retried_attempted ?? 0}`,
    ].join("\n");
  }

  if (alert.type === "feedback") {
    const issue =
      typeof alert.summary.issue_description === "string"
        ? alert.summary.issue_description
        : "AI answer was reported by a user";
    const question =
      typeof alert.summary.question === "string"
        ? alert.summary.question
        : "N/A";
    const answer =
      typeof alert.summary.answer === "string"
        ? truncateForSlack(alert.summary.answer)
        : "N/A";
    const chatUrl =
      typeof alert.summary.chatUrl === "string" ? alert.summary.chatUrl : null;

    const lines = [
      `${severity === "high" ? "🚨 " : ""}*${severityLabel} severity alert*${mention}`,
      `*Issue*: ${issue}`,
      `*Question*: ${question}`,
      `*Answer*: ${answer}`,
    ];
    if (chatUrl) {
      lines.push(`<${chatUrl}|Open chat>`);
    }
    return lines.join("\n");
  }

  const title =
    typeof alert.summary.title === "string"
      ? alert.summary.title
      : `DevAssist ${alert.type} alert`;

  return `*[DevAssist | ${severity.toUpperCase()} | ${alert.type}]*${mention} #${alert.id}: ${title}`;
}

async function isAuthorizedServiceRequest(params: {
  req: Request;
  supabaseUrl: string;
  serviceRoleKey: string;
}): Promise<boolean> {
  const apiKeyHeader = params.req.headers.get("apikey")?.trim();
  const authHeader = params.req.headers.get("authorization")?.trim();
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : undefined;

  const candidate = apiKeyHeader || bearerToken;
  if (!candidate) {
    return false;
  }

  if (candidate === params.serviceRoleKey) {
    return true;
  }

  // Support Supabase sb_secret_* keys passed from Vault in pg_cron headers.
  try {
    const verifyRes = await fetch(
      `${params.supabaseUrl}/auth/v1/admin/users?per_page=1`,
      {
        headers: {
          apikey: candidate,
          Authorization: `Bearer ${candidate}`,
        },
        signal: AbortSignal.timeout(4000),
      },
    );
    return verifyRes.ok;
  } catch {
    return false;
  }
}

async function sendToSlack(
  webhookUrl: string | undefined,
  text: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!webhookUrl) {
    return { ok: false, error: "SLACK_WEBHOOK_URL secret is not set" };
  }
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      return {
        ok: false,
        error: `Slack HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 200)}` : ""}`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Slack request failed",
    };
  }
}

Deno.serve(async (req) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const slackWebhookUrl = Deno.env.get("SLACK_WEBHOOK_URL");

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({
        error: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const authorized = await isAuthorizedServiceRequest({
    req,
    supabaseUrl,
    serviceRoleKey,
  });
  if (!authorized) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // 1. Re-attempt all unsent alerts first
  const { data: pendingAlerts, error: pendingError } = await supabase
    .from("alerts")
    .select("id, type, severity, summary, created_at")
    .eq("slack_sent", false)
    .order("created_at", { ascending: true });

  if (pendingError) {
    return new Response(JSON.stringify({ error: pendingError.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  let retriedSent = 0;
  let retriedFailed = 0;
  for (const alert of (pendingAlerts ?? []) as AlertRow[]) {
    const delivery = await sendToSlack(slackWebhookUrl, formatAlertText(alert));
    if (delivery.ok) {
      retriedSent += 1;
      await supabase
        .from("alerts")
        .update({ slack_sent: true, slack_error: null })
        .eq("id", alert.id);
    } else {
      retriedFailed += 1;
      await supabase
        .from("alerts")
        .update({ slack_sent: false, slack_error: delivery.error })
        .eq("id", alert.id);
    }
  }

  // 2. Aggregate last 24 hours across chats, messages, alerts, and daily_usage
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
      .ilike("content", `%${NO_CONTEXT_PREFIX}%`),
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
  const usageRows = (usageRes.data ?? []) as Array<{
    tokens_used: number;
    request_count: number;
  }>;

  const summary = {
    title: "Daily summary (last 24h)",
    window_start: sinceIso,
    window_end: now.toISOString(),
    total_chats: chatsRes.count ?? 0,
    feedback_count: alertRows.filter((a) => a.type === "feedback").length,
    idk_count: idkRes.count ?? 0,
    outage_count: alertRows.filter((a) => a.type === "outage").length,
    limit_count: alertRows.filter((a) => a.type === "limit").length,
    tokens_used: usageRows.reduce((s, r) => s + (r.tokens_used ?? 0), 0),
    request_count: usageRows.reduce((s, r) => s + (r.request_count ?? 0), 0),
    retried_attempted: (pendingAlerts ?? []).length,
    retried_sent: retriedSent,
    retried_failed: retriedFailed,
  };

  // 3. Persist daily_summary alert (severity 'low' -> no @here) and post to Slack
  const { data: insertedSummary, error: insertError } = await supabase
    .from("alerts")
    .insert({
      user_id: null,
      type: "daily_summary",
      severity: "low",
      summary,
      slack_sent: false,
    })
    .select("id, type, severity, summary, created_at")
    .single();

  if (insertError || !insertedSummary) {
    return new Response(
      JSON.stringify({
        error: insertError?.message ?? "Failed to save summary",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const summaryDelivery = await sendToSlack(
    slackWebhookUrl,
    formatAlertText(insertedSummary as AlertRow),
  );

  await supabase
    .from("alerts")
    .update(
      summaryDelivery.ok
        ? { slack_sent: true, slack_error: null }
        : { slack_sent: false, slack_error: summaryDelivery.error },
    )
    .eq("id", (insertedSummary as AlertRow).id);

  return new Response(
    JSON.stringify({
      summary,
      slackSent: summaryDelivery.ok,
      slackError: summaryDelivery.ok ? null : summaryDelivery.error,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
});
