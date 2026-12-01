import { AuthButton } from "@/components/auth-button";
import { EnvVarWarning } from "@/components/env-var-warning";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasEnvVars } from "@/lib/utils";
import { Bell, Code2, FileText, MessageSquare, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

export default function Home() {
  return (
    <main className="min-h-screen flex flex-col bg-background">
      <nav className="w-full border-b">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 text-sm">
          <div className="flex items-center gap-3 font-semibold">
            <Link href="/" className="text-base font-bold tracking-tight">
              DevAssist
            </Link>
            <Badge
              variant="outline"
              className="hidden sm:inline-flex text-[11px]"
            >
              Private AI Workspace
            </Badge>
          </div>
          <div className="flex items-center gap-3">
            <ThemeSwitcher />
            {!hasEnvVars ? (
              <EnvVarWarning />
            ) : (
              <Suspense>
                <AuthButton />
              </Suspense>
            )}
          </div>
        </div>
      </nav>

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center gap-12 px-4 py-12 sm:px-6">
        <section className="mx-auto max-w-2xl space-y-5 text-center">
          <Badge variant="secondary" className="text-xs">
            Grounded Documentation RAG · Monaco Code Diffs · Slack Alerts
          </Badge>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Private AI Developer Assistant for Your Engineering Team
          </h1>
          <p className="text-sm text-muted-foreground sm:text-base">
            Upload project specifications, chat with strict citation-backed AI,
            review structured code edits side-by-side, and monitor quality and
            token budgets with automated Slack alerts.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button asChild size="lg">
              <Link href="/protected">Open Workspace</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/auth/login">Sign in</Link>
            </Button>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <FileText className="h-5 w-5 text-primary mb-1" />
              <CardTitle className="text-base">Project RAG</CardTitle>
              <CardDescription className="text-xs">
                PDF & Markdown indexing into pgvector with strict page & section
                citations.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <MessageSquare className="h-5 w-5 text-primary mb-1" />
              <CardTitle className="text-base">Streaming Chat</CardTitle>
              <CardDescription className="text-xs">
                Persistent history, custom instructions, Gemini/Groq automatic
                fallback.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <Code2 className="h-5 w-5 text-primary mb-1" />
              <CardTitle className="text-base">Code Assistant</CardTitle>
              <CardDescription className="text-xs">
                Monaco Editor diffs with per-hunk Accept/Reject and Supabase
                version undo.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <Bell className="h-5 w-5 text-primary mb-1" />
              <CardTitle className="text-base">Alerts & Limits</CardTitle>
              <CardDescription className="text-xs">
                Slack triage for reported answers, outage alerts, token caps,
                and daily summaries.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0 text-[11px] text-muted-foreground flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Row-Level Security enabled
            </CardContent>
          </Card>
        </section>
      </div>
    </main>
  );
}
