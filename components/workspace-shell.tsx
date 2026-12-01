"use client";

import { ProjectProvider, useProject } from "@/components/project-context";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
}

const WORKSPACE_NAV: NavItem[] = [
  {
    href: "/protected",
    label: "Dashboard",
    description: "Usage and activity",
    icon: LayoutDashboard,
  },
  {
    href: "/chat",
    label: "AI Chat",
    description: "Ask questions about project documentation",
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
  {
    href: "/alerts",
    label: "Alerts",
    description: "Feedback and system alerts",
    icon: Bell,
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
  children: ReactNode;
}) {
  const [role, setRole] = useState<"admin" | "user" | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { role?: string } | null) => {
        if (active && (data?.role === "admin" || data?.role === "user")) {
          setRole(data.role);
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <ProjectProvider>
      <div className="min-h-screen flex flex-col bg-background">
        <header className="w-full border-b bg-background/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
            <div className="flex items-center gap-3">
              <Link
                href="/protected"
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

        <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-5 sm:px-6 md:grid-cols-[240px_1fr]">
          <aside className="flex flex-col gap-4">
            <SidebarProjectPicker />

            <nav aria-label="Workspace navigation" className="space-y-1">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Workspace navigation
              </p>
              {WORKSPACE_NAV.map((item) => {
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
          </aside>

          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </ProjectProvider>
  );
}
