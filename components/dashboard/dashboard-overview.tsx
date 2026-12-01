"use client";

import type { AdminOverviewStats } from "@/app/api/admin/overview/route";
import type { IndexedDocumentSummary } from "@/app/api/documents/route";
import { useProject } from "@/components/project-context";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ChatRecord } from "@/lib/chat/persistence";
import type { DailyUsageSummary } from "@/lib/usage/token-limits";
import {
  Bell,
  Code2,
  FileText,
  MessageSquare,
  Shield,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

export function DashboardOverview() {
  const { projects, selectedProjectId, selectedProject } = useProject();
  const [documentsCount, setDocumentsCount] = useState(0);
  const [chunksCount, setChunksCount] = useState(0);
  const [chatsCount, setChatsCount] = useState(0);
  const [usage, setUsage] = useState<DailyUsageSummary | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminStats, setAdminStats] = useState<AdminOverviewStats | null>(null);
  const [adminMigrationMessage, setAdminMigrationMessage] = useState<
    string | null
  >(null);

  useEffect(() => {
    let active = true;

    async function loadSummary() {
      try {
        const [chatsRes, usageRes, profileRes] = await Promise.all([
          fetch("/api/chats"),
          fetch("/api/usage"),
          fetch("/api/profile"),
        ]);
        if (chatsRes.ok && active) {
          const chatsData = (await chatsRes.json()) as { chats?: ChatRecord[] };
          setChatsCount(chatsData.chats?.length ?? 0);
        }
        if (usageRes.ok && active) {
          const usageData = (await usageRes.json()) as DailyUsageSummary;
          setUsage(usageData);
        }
        if (profileRes.ok && active) {
          const profileData = (await profileRes.json()) as {
            isAdmin?: boolean;
          };
          if (profileData.isAdmin) {
            setIsAdmin(true);
            const adminRes = await fetch("/api/admin/overview");
            if (adminRes.ok && active) {
              const adminData = (await adminRes.json()) as {
                stats?: AdminOverviewStats | null;
                migrationRequired?: boolean;
                message?: string;
              };
              setAdminStats(adminData.stats ?? null);
              if (adminData.migrationRequired && adminData.message) {
                setAdminMigrationMessage(adminData.message);
              }
            }
          }
        }
      } catch {
        // Non-fatal if tables aren't created yet
      }

      if (selectedProjectId === null) {
        if (active) {
          setDocumentsCount(0);
          setChunksCount(0);
        }
        return;
      }

      try {
        const docsRes = await fetch(
          `/api/documents?projectId=${selectedProjectId}`,
        );
        if (docsRes.ok && active) {
          const docsData = (await docsRes.json()) as {
            documents?: IndexedDocumentSummary[];
          };
          const docs = docsData.documents ?? [];
          setDocumentsCount(docs.length);
          setChunksCount(
            docs.reduce((sum, doc) => sum + (doc.chunkCount ?? 0), 0),
          );
        }
      } catch {
        // Non-fatal if document_chunks isn't created yet
      }
    }

    void loadSummary();
    return () => {
      active = false;
    };
  }, [selectedProjectId]);

  const usagePercent = usage
    ? Math.min(100, Math.round((usage.tokensUsed / usage.dailyLimit) * 100))
    : 0;
  const limitReached = usage ? usage.tokensUsed >= usage.dailyLimit : false;

  return (
    <div className="space-y-6 w-full">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Admin Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Organization-wide system health, users, alerts, and usage metrics
          {selectedProject ? ` (Active project: ${selectedProject.name})` : ""}.
        </p>
      </div>

      {isAdmin && (
        <Card className="border-primary/30 bg-muted/20">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">
                  Admin System Overview
                </CardTitle>
              </div>
              <Badge variant="default" className="text-[10px]">
                Administrator
              </Badge>
            </div>
            <CardDescription className="text-xs">
              Organization-wide metrics across users, projects, providers, and
              alerts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {adminMigrationMessage ? (
              <p className="rounded-md border bg-background px-3 py-2 text-xs text-muted-foreground">
                {adminMigrationMessage}
              </p>
            ) : adminStats ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded-md border bg-background p-3">
                  <p className="text-[11px] text-muted-foreground">
                    Users (24h Active)
                  </p>
                  <p className="text-lg font-bold">
                    {adminStats.totalUsers}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({adminStats.activeUsers24h} active)
                    </span>
                  </p>
                </div>
                <div className="rounded-md border bg-background p-3">
                  <p className="text-[11px] text-muted-foreground">
                    Projects & Docs
                  </p>
                  <p className="text-lg font-bold">
                    {adminStats.totalProjects}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      / {adminStats.totalDocuments} docs ({adminStats.totalChunks}{" "}
                      chunks)
                    </span>
                  </p>
                </div>
                <div className="rounded-md border bg-background p-3">
                  <p className="text-[11px] text-muted-foreground">
                    Conversations
                  </p>
                  <p className="text-lg font-bold">
                    {adminStats.totalChats}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({adminStats.totalMessages} msgs)
                    </span>
                  </p>
                </div>
                <div className="rounded-md border bg-background p-3">
                  <p className="text-[11px] text-muted-foreground">
                    Tokens & Providers
                  </p>
                  <p className="text-lg font-bold">
                    {adminStats.totalTokensUsed.toLocaleString()}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    Gemini {adminStats.geminiRequests} (fail{" "}
                    {adminStats.geminiFailures}) · Groq{" "}
                    {adminStats.groqRequests} (fail {adminStats.groqFailures})
                  </p>
                </div>
                <div className="rounded-md border bg-background p-3">
                  <p className="text-[11px] text-muted-foreground">
                    Alerts & Feedback
                  </p>
                  <p className="text-lg font-bold">
                    {adminStats.unresolvedAlerts}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      open / {adminStats.resolvedAlerts} resolved
                    </span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {adminStats.feedbackReports} reports ·{" "}
                    {adminStats.outageAlerts} outages · {adminStats.limitAlerts}{" "}
                    limits
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Loading admin metrics...
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {isAdmin && adminStats?.users && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">
                  Users ({adminStats.users.length})
                </CardTitle>
              </div>
              <Badge variant="outline" className="text-[10px]">
                Admin Only
              </Badge>
            </div>
            <CardDescription className="text-xs">
              Registered accounts, roles, workspace activity, and today&apos;s
              token consumption.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {adminStats.users.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No user profiles found.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Email</th>
                      <th className="py-2 pr-3 font-medium">Role</th>
                      <th className="py-2 pr-3 font-medium">Projects</th>
                      <th className="py-2 pr-3 font-medium">Chats</th>
                      <th className="py-2 pr-3 font-medium">
                        Tokens Today (Req)
                      </th>
                      <th className="py-2 font-medium">Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminStats.users.map((u) => (
                      <tr key={u.id} className="border-b last:border-0">
                        <td className="py-2 pr-3 font-medium">
                          {u.email ?? u.id}
                        </td>
                        <td className="py-2 pr-3">
                          <Badge
                            variant={
                              u.role === "admin" ? "default" : "secondary"
                            }
                            className="text-[10px] capitalize"
                          >
                            {u.role}
                          </Badge>
                        </td>
                        <td className="py-2 pr-3">{u.projectsCount}</td>
                        <td className="py-2 pr-3">{u.chatsCount}</td>
                        <td className="py-2 pr-3">
                          {u.tokensUsedToday.toLocaleString()} (
                          {u.requestCountToday})
                        </td>
                        <td className="py-2 text-muted-foreground">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Projects</CardDescription>
            <CardTitle className="text-2xl">{projects.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Active:{" "}
            <span className="font-medium text-foreground">
              {selectedProject?.name ?? "None selected"}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Indexed Documents
            </CardDescription>
            <CardTitle className="text-2xl">{documentsCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {chunksCount} embedded vector chunk{chunksCount === 1 ? "" : "s"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Saved Chats</CardDescription>
            <CardTitle className="text-2xl">{chatsCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Grounded with project RAG & Gemini/Groq fallback
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription className="text-xs">
                Daily Token Usage
              </CardDescription>
              {limitReached && (
                <Badge variant="destructive" className="text-[10px]">
                  Limit Reached
                </Badge>
              )}
            </div>
            <CardTitle className="text-2xl">
              {usage ? usage.tokensUsed.toLocaleString() : "0"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-muted-foreground">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full transition-all ${
                  limitReached ? "bg-destructive" : "bg-primary"
                }`}
                style={{ width: `${usagePercent}%` }}
              />
            </div>
            <p>
              {usage
                ? `${usagePercent}% of ${usage.dailyLimit.toLocaleString()} limit · ${usage.requestCount} req today`
                : "Tracking UTC daily usage"}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/documents" className="group">
          <Card className="h-full transition-colors group-hover:border-primary/50">
            <CardHeader>
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">1. Documents</CardTitle>
              </div>
              <CardDescription className="text-xs">
                Upload PDF and Markdown files to embed and index into your
                active project.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link href="/chat" className="group">
          <Card className="h-full transition-colors group-hover:border-primary/50">
            <CardHeader>
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">2. AI Chat</CardTitle>
              </div>
              <CardDescription className="text-xs">
                Ask questions grounded in your project documentation with source
                citations.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link href="/editor" className="group">
          <Card className="h-full transition-colors group-hover:border-primary/50">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-primary" />
                <CardTitle className="text-base">3. Code Assistant</CardTitle>
              </div>
              <CardDescription className="text-xs">
                Check code against project docs, review side-by-side diffs, and
                save versions.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link href="/alerts" className="group">
          <Card className="h-full transition-colors group-hover:border-primary/50">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-primary" />
                  <CardTitle className="text-base">4. Alerts</CardTitle>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  Slack & Limits
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Feedback reports, provider outages, Slack retry queue, and usage
                limit alerts.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>
    </div>
  );
}
