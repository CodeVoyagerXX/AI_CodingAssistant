"use client";

import type {
  AlertRecord,
  AlertSeverity,
  AlertType,
  RetryAlertsResult,
} from "@/lib/alerts/alerts-service";
import type { RunDailySummaryResult } from "@/lib/alerts/daily-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

function toChatPath(chatUrl: unknown, chatId: unknown): string | null {
  if (typeof chatId === "number" && Number.isInteger(chatId) && chatId > 0) {
    return `/chat?chatId=${chatId}`;
  }
  if (typeof chatUrl === "string") {
    try {
      const parsed = new URL(chatUrl);
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return chatUrl.startsWith("/") ? chatUrl : null;
    }
  }
  return null;
}

export function AlertsWorkspace() {
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isRunningSummary, setIsRunningSummary] = useState(false);
  const [typeFilter, setTypeFilter] = useState<"all" | AlertType>("all");
  const [severityFilter, setSeverityFilter] = useState<"all" | AlertSeverity>(
    "all",
  );
  const [statusFilter, setStatusFilter] = useState<
    "all" | "unresolved" | "resolved"
  >("all");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/alerts");
      const data = (await res.json()) as {
        alerts?: AlertRecord[];
        isAdmin?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load alerts");
      }
      setAlerts(data.alerts ?? []);
      setIsAdmin(typeof data.isAdmin === "boolean" ? data.isAdmin : null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load alerts");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const handleRetryUnsent = async () => {
    setIsRetrying(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry" }),
      });
      const data = (await res.json()) as RetryAlertsResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Retry failed");
      }
      setStatusMessage(
        `Retried ${data.attempted} pending alert(s): ${data.sent} sent, ${data.failed} failed.`,
      );
      await loadAlerts();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Retry failed");
    } finally {
      setIsRetrying(false);
    }
  };

  const handleRunDailySummary = async () => {
    setIsRunningSummary(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/alerts/daily-summary", {
        method: "POST",
      });
      const data = (await res.json()) as RunDailySummaryResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Daily summary failed");
      }
      setStatusMessage(
        data.slackSent
          ? `Daily summary generated & sent to Slack (retried ${data.retry.sent}/${data.retry.attempted} pending).`
          : `Daily summary saved to DB (Slack pending: ${data.slackError ?? "webhook error"}).`,
      );
      await loadAlerts();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to run daily summary",
      );
    } finally {
      setIsRunningSummary(false);
    }
  };

  const handleToggleResolved = async (alert: AlertRecord) => {
    setError(null);
    try {
      const res = await fetch(`/api/alerts/${alert.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved: !alert.resolved }),
      });
      const data = (await res.json()) as {
        alert?: AlertRecord;
        error?: string;
      };
      if (!res.ok || !data.alert) {
        throw new Error(data.error ?? "Failed to update alert");
      }
      setAlerts((prev) =>
        prev.map((a) => (a.id === alert.id ? data.alert! : a)),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update alert");
    }
  };

  const filteredAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      if (typeFilter !== "all" && alert.type !== typeFilter) return false;
      if (severityFilter !== "all" && alert.severity !== severityFilter) {
        return false;
      }
      if (statusFilter === "unresolved" && alert.resolved) return false;
      if (statusFilter === "resolved" && !alert.resolved) return false;
      return true;
    });
  }, [alerts, typeFilter, severityFilter, statusFilter]);

  const pendingSlackCount = alerts.filter((a) => !a.slack_sent).length;

  return (
    <div className="space-y-4 w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">Alerts</h1>
            {isAdmin !== null && (
              <Badge variant={isAdmin ? "default" : "secondary"}>
                {isAdmin ? "Admin (All Alerts)" : "User (Own Alerts)"}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Persisted feedback reports, outages, limit notices, and Slack
            delivery retry queue.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isRunningSummary}
              onClick={() => void handleRunDailySummary()}
            >
              {isRunningSummary ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CalendarClock className="h-3.5 w-3.5" />
              )}
              Run Daily Summary
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRetrying || pendingSlackCount === 0}
            onClick={() => void handleRetryUnsent()}
          >
            {isRetrying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Retry Unsent ({pendingSlackCount})
          </Button>
        </div>
      </div>

      {statusMessage && (
        <p className="rounded-md border bg-muted/50 px-3 py-2 text-xs">
          {statusMessage}
        </p>
      )}

      {error && (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                Recorded Alerts ({filteredAlerts.length}
                {filteredAlerts.length !== alerts.length
                  ? ` of ${alerts.length}`
                  : ""}
                )
              </CardTitle>
              <CardDescription className="text-xs">
                Every alert is saved to Supabase first; failed Slack webhooks
                stay queued with <code>slack_sent = false</code> for retry.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Filter by alert type"
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as "all" | AlertType)
                }
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="all">All types</option>
                <option value="feedback">Feedback</option>
                <option value="outage">Outage</option>
                <option value="limit">Limit</option>
                <option value="daily_summary">Daily Summary</option>
              </select>

              <select
                aria-label="Filter by severity"
                value={severityFilter}
                onChange={(e) =>
                  setSeverityFilter(e.target.value as "all" | AlertSeverity)
                }
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="all">All severities</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as "all" | "unresolved" | "resolved",
                  )
                }
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="all">All statuses</option>
                <option value="unresolved">Unresolved</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-xs text-muted-foreground">Loading alerts...</p>
          ) : filteredAlerts.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {alerts.length === 0
                ? "No alerts recorded yet."
                : "No alerts match the selected filters."}
            </p>
          ) : (
            <div className="space-y-3">
              {filteredAlerts.map((alert) => {
                const summary = alert.summary ?? {};
                const headline =
                  typeof summary.issue_description === "string"
                    ? summary.issue_description
                    : typeof summary.title === "string"
                      ? summary.title
                      : typeof summary.message === "string"
                        ? summary.message
                        : `Alert #${alert.id}`;
                const chatPath = toChatPath(summary.chatUrl, summary.chatId);

                return (
                  <div
                    key={alert.id}
                    className="space-y-2 rounded-md border p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{alert.type}</Badge>
                        {alert.severity && (
                          <Badge
                            variant={
                              alert.severity === "high"
                                ? "destructive"
                                : "outline"
                            }
                          >
                            {alert.severity}
                          </Badge>
                        )}
                        <Badge
                          variant={alert.slack_sent ? "outline" : "destructive"}
                        >
                          {alert.slack_sent ? "Slack Sent" : "Slack Pending"}
                        </Badge>
                        {alert.resolved && (
                          <Badge variant="outline">Resolved</Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {chatPath && (
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                          >
                            <Link href={chatPath}>
                              <ExternalLink className="h-3 w-3" />
                              Open Chat
                            </Link>
                          </Button>
                        )}
                        {isAdmin && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => void handleToggleResolved(alert)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {alert.resolved ? "Reopen" : "Mark Resolved"}
                          </Button>
                        )}
                      </div>
                    </div>

                    <p className="font-medium text-foreground">{headline}</p>

                    {typeof summary.question === "string" && (
                      <div className="rounded bg-muted/40 p-2 space-y-1">
                        <p>
                          <span className="font-semibold">Question:</span>{" "}
                          {summary.question}
                        </p>
                        {typeof summary.answer === "string" && (
                          <p className="line-clamp-3 text-muted-foreground">
                            <span className="font-semibold text-foreground">
                              Answer:
                            </span>{" "}
                            {summary.answer}
                          </p>
                        )}
                      </div>
                    )}

                    <details className="text-[11px] text-muted-foreground">
                      <summary className="cursor-pointer hover:text-foreground">
                        Raw payload
                      </summary>
                      <pre className="mt-1 overflow-x-auto rounded bg-muted/50 p-2 font-mono text-[11px] text-foreground">
                        {JSON.stringify(alert.summary, null, 2)}
                      </pre>
                    </details>

                    {alert.slack_error && (
                      <p className="text-[11px] text-destructive">
                        Slack error: {alert.slack_error}
                      </p>
                    )}

                    <p className="text-[11px] text-muted-foreground">
                      ID #{alert.id} ·{" "}
                      {new Date(alert.created_at).toLocaleString()}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
