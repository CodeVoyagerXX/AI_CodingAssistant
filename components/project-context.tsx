"use client";

import type { ProjectRecord } from "@/app/api/projects/route";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

const STORAGE_KEY = "devassist.activeProjectId";

interface ProjectContextValue {
  projects: ProjectRecord[];
  selectedProjectId: number | null;
  selectedProject: ProjectRecord | null;
  isLoadingProjects: boolean;
  projectError: string | null;
  setSelectedProjectId: (id: number | null) => void;
  refreshProjects: () => Promise<void>;
  createProject: (name: string) => Promise<ProjectRecord>;
  renameProject: (id: number, name: string) => Promise<ProjectRecord>;
  deleteProject: (id: number) => Promise<void>;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectIdState] = useState<
    number | null
  >(null);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [projectError, setProjectError] = useState<string | null>(null);

  const setSelectedProjectId = useCallback((id: number | null) => {
    setSelectedProjectIdState(id);
    try {
      if (id !== null) {
        localStorage.setItem(STORAGE_KEY, String(id));
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // localStorage unavailable
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    setIsLoadingProjects(true);
    setProjectError(null);
    try {
      const res = await fetch("/api/projects");
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to load projects");
      }
      const data = (await res.json()) as { projects?: ProjectRecord[] };
      const list = data.projects ?? [];
      setProjects(list);

      let storedId: number | null = null;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? Number(raw) : NaN;
        if (Number.isInteger(parsed) && parsed > 0) {
          storedId = parsed;
        }
      } catch {
        // Ignore storage errors
      }

      setSelectedProjectIdState((prev) => {
        const candidate = prev ?? storedId;
        if (candidate !== null && list.some((p) => p.id === candidate)) {
          return candidate;
        }
        return list[0]?.id ?? null;
      });
    } catch (err: unknown) {
      setProjectError(
        err instanceof Error ? err.message : "Failed to load projects",
      );
    } finally {
      setIsLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  const createProject = useCallback(
    async (name: string): Promise<ProjectRecord> => {
      const trimmed = name.trim();
      if (!trimmed) {
        throw new Error("Project name is required");
      }
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = (await res.json()) as {
        project?: ProjectRecord;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error ?? "Failed to create project");
      }
      const created = data.project;
      setProjects((prev) => [created, ...prev]);
      setSelectedProjectId(created.id);
      return created;
    },
    [setSelectedProjectId],
  );

  const renameProject = useCallback(
    async (id: number, name: string): Promise<ProjectRecord> => {
      const trimmed = name.trim();
      if (!trimmed) {
        throw new Error("Project name is required");
      }
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = (await res.json()) as {
        project?: ProjectRecord;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error ?? "Failed to rename project");
      }
      const updated = data.project;
      setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
      return updated;
    },
    [],
  );

  const deleteProject = useCallback(
    async (id: number): Promise<void> => {
      const res = await fetch(`/api/projects/${id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to delete project");
      }
      setProjects((prev) => {
        const remaining = prev.filter((p) => p.id !== id);
        if (selectedProjectId === id) {
          setSelectedProjectId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    },
    [selectedProjectId, setSelectedProjectId],
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );

  const value = useMemo<ProjectContextValue>(
    () => ({
      projects,
      selectedProjectId,
      selectedProject,
      isLoadingProjects,
      projectError,
      setSelectedProjectId,
      refreshProjects,
      createProject,
      renameProject,
      deleteProject,
    }),
    [
      projects,
      selectedProjectId,
      selectedProject,
      isLoadingProjects,
      projectError,
      setSelectedProjectId,
      refreshProjects,
      createProject,
      renameProject,
      deleteProject,
    ],
  );

  return (
    <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>
  );
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) {
    throw new Error("useProject must be used inside a ProjectProvider");
  }
  return ctx;
}
