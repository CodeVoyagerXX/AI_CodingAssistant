export type SlackDeliveryResult =
  | { ok: true }
  | { ok: false; error: string };

export interface SlackAlertPayload {
  id: number;
  type: string;
  severity: string | null;
  summary: Record<string, unknown>;
  createdAt: string;
}

const SLACK_TIMEOUT_MS = 8000;

function truncateForSlack(value: string, maxLength = 500): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength)}...`;
}

/**
 * Formats an alert record into a Slack incoming webhook message, including
 * `<!here>` (@here) for high-severity alerts.
 */
export function formatSlackAlertText(alert: SlackAlertPayload): string {
  const severity = (alert.severity ?? "medium").toLowerCase();
  const severityLabel =
    severity.charAt(0).toUpperCase() + severity.slice(1);
  const mention = severity === "high" ? " <!here>" : "";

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

    const via =
      alert.summary.feedback_type === "thumbs_down" ? "👎 thumbs-down" : "Report";
    const lines = [
      `${severity === "high" ? "🚨 " : ""}*${severityLabel} severity alert* · ${via}${mention}`,
      `*Issue*: ${issue}`,
      `*Question*: ${question}`,
      `*Answer*: ${answer}`,
    ];
    if (chatUrl) {
      lines.push(`<${chatUrl}|Open chat>`);
    }
    return lines.join("\n");
  }

  if (alert.type === "daily_summary") {
    return [
      `*DevAssist Daily Summary* (last 24h)`,
      `• *Total chats*: ${alert.summary.total_chats ?? 0}`,
      `• *Feedback reports (thumbs down)*: ${alert.summary.feedback_count ?? 0}`,
      `• *"I don't know" answers*: ${alert.summary.idk_count ?? 0}`,
      `• *Provider outages*: ${alert.summary.outage_count ?? 0}`,
      `• *Limit alerts*: ${alert.summary.limit_count ?? 0}`,
      `• *Tokens used*: ${alert.summary.tokens_used ?? 0} (${alert.summary.request_count ?? 0} requests)`,
      `• *Pending alerts retried*: ${alert.summary.retried_sent ?? 0}/${alert.summary.retried_attempted ?? 0}`,
    ].join("\n");
  }

  const title =
    typeof alert.summary.title === "string"
      ? alert.summary.title
      : typeof alert.summary.message === "string"
        ? alert.summary.message
        : `DevAssist ${alert.type} alert`;

  const detailsLines = Object.entries(alert.summary)
    .filter(([key]) => key !== "title")
    .map(([key, value]) => {
      const serialized =
        typeof value === "string" ? value : JSON.stringify(value);
      return `• *${key}*: ${serialized}`;
    });

  return [
    `*[DevAssist | ${severity.toUpperCase()} | ${alert.type}]*${mention} #${alert.id}: ${title}`,
    ...detailsLines,
    `_Created: ${alert.createdAt}_`,
  ].join("\n");
}

/**
 * Sends a payload to SLACK_WEBHOOK_URL. Never throws; returns delivery status
 * so the caller can persist `slack_sent` / `slack_error` without blocking UX.
 */
export async function sendSlackWebhook(
  text: string,
  webhookUrl = process.env.SLACK_WEBHOOK_URL,
): Promise<SlackDeliveryResult> {
  if (!webhookUrl) {
    return { ok: false, error: "SLACK_WEBHOOK_URL is not configured" };
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return {
        ok: false,
        error: `Slack returned HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
      };
    }

    return { ok: true };
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to reach Slack webhook";
    return { ok: false, error: message };
  }
}
