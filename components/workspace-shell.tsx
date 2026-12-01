"use client";

import { ProjectProvider, useProject } from "@/components/project-context";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DailyUsageSummary } from "@/lib/usage/token-limits";
import {
  Bell,
  Code2,
  FileText,
  FolderPlus,
  LayoutDashboard,
  MessageSquare,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

export type WorkspacePath =
  | "/protected"
  | "/chat"
  | "/documents"
  | "/editor"
  | "/alerts";

interface NavItem {
  href: WorkspacePath;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}

const WORKSPACE_NAV: NavItem[] = [
  {
    href: "/protected",
    label: "Admin Dashboard",
    description: "Overview, users & metrics",
    icon: LayoutDashboard,
    adminOnly: true,
  },
  {
    href: "/alerts",
    label: "Alerts",
    description: "Feedback & system alerts",
    icon: Bell,
    adminOnly: true,
  },
  {
    href: "/chat",
    label: "AI Chat",
    description: "Ask the docs, fix code side by side",
    icon: MessageSquare,
  },
  {
    href: "/documents",
    label: "Documents",
    description: "Upload and manage PDF/MD files",
    icon: FileText,
  },
  {
    href: "/editor",
    label: "Code Assistant",
    description: "Edit code and review diffs",
    icon: Code2,
  },
];

function SidebarProjectPicker() {
  const {
    projects,
    selectedProjectId,
    setSelectedProjectId,
    createProject,
    projectError,
  } = useProject();
  const [newName, setNewName] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  const handleCreate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!newName.trim() || isAdding) return;
    setIsAdding(true);
    try {
      await createProject(newName);
      setNewName("");
      setShowCreate(false);
    } catch {
      // Errors surfaced via ProjectContext
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Active Project
        </span>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
        >
          <FolderPlus className="h-3 w-3" />
          New
        </button>
      </div>

      <select
        aria-label="Active Project"
        value={selectedProjectId ?? ""}
        onChange={(e) => {
          const val = Number(e.target.value);
          setSelectedProjectId(Number.isInteger(val) && val > 0 ? val : null);
        }}
        className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {projects.length === 0 ? (
          <option value="">No projects yet</option>
        ) : (
          projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))
        )}
      </select>

      {showCreate && (
        <form onSubmit={handleCreate} className="flex gap-1.5">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. Payments API"
            className="h-7 text-xs"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={!newName.trim() || isAdding}
            className="h-7 px-2 text-xs"
          >
            Add
          </Button>
        </form>
      )}

      {projectError && (
        <p className="text-[11px] text-destructive">{projectError}</p>
      )}
    </div>
  );
}

export function WorkspaceShell({
  activePath,
  authSlot,
  children,
}: {
  activePath: WorkspacePath;
  authSlot: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const maxWidth = "max-w-7xl";
  const [role, setRole] = useState<"admin" | "user" | null>(null);
  const [usage, setUsage] = useState<DailyUsageSummary | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/profile"), fetch("/api/usage")])
      .then(async ([profRes, usageRes]) => {
        if (!active) return;
        if (profRes.ok) {
          const data = (await profRes.json()) as { role?: string };
          if (data?.role === "admin" || data?.role === "user") {
            setRole(data.role);
          }
        }
        if (usageRes.ok) {
          const usageData = (await usageRes.json()) as DailyUsageSummary;
          setUsage(usageData);
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, [activePath]);

  const visibleNav = WORKSPACE_NAV.filter(
    (item) => !item.adminOnly || role === "admin",
  );
  const homeHref = role === "admin" ? "/protected" : "/chat";
  const usagePercent = usage
    ? Math.min(100, Math.round((usage.tokensUsed / usage.dailyLimit) * 100))
    : 0;
  const limitReached = usage ? usage.tokensUsed >= usage.dailyLimit : false;

  return (
    <ProjectProvider>
      <div className="min-h-screen flex flex-col bg-background">
        <header className="w-full border-b bg-background/95 backdrop-blur">
          <div className={`mx-auto flex h-14 ${maxWidth} items-center justify-between px-4 sm:px-6`}>
            <div className="flex items-center gap-3">
              <Link
                href={homeHref}
                className="text-base font-bold tracking-tight"
              >
                DevAssist
              </Link>
              <Badge
                variant="outline"
                className="gap-1.5 text-[11px] font-medium"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Online
              </Badge>
              {role && (
                <Badge
                  variant={role === "admin" ? "default" : "secondary"}
                  className="text-[11px] capitalize"
                >
                  {role}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-3">
              <ThemeSwitcher />
              {authSlot}
            </div>
          </div>
        </header>

        <div className={`mx-auto grid w-full ${maxWidth} flex-1 gap-6 px-4 py-5 sm:px-6 md:grid-cols-[240px_1fr]`}>
          <aside className="flex flex-col gap-4">
            <SidebarProjectPicker />

            <nav aria-label="Workspace navigation" className="space-y-1">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Workspace navigation
              </p>
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const isActive = activePath === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                      isActive
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    }`}
                  >
                    <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium leading-tight text-foreground">
                        {item.label}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                        {item.description}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </nav>

            {usage && (
              <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Daily Tokens
                  </span>
                  {limitReached ? (
                    <Badge variant="destructive" className="text-[10px]">
                      Limit Reached
                    </Badge>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      {usagePercent}%
                    </span>
                  )}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full transition-all ${
                      limitReached ? "bg-destructive" : "bg-primary"
                    }`}
                    style={{ width: `${usagePercent}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {usage.tokensUsed.toLocaleString()} /{" "}
                  {usage.dailyLimit.toLocaleString()} today
                </p>
              </div>
            )}
          </aside>

          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </ProjectProvider>
  );
}
