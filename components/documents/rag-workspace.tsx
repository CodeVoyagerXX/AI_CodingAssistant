"use client";

import type { IndexedDocumentSummary } from "@/app/api/documents/route";
import type { ProjectRecord } from "@/app/api/projects/route";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Citation } from "@/lib/documents/rag";
import {
  FileText,
  FolderPlus,
  Loader2,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

interface RagResponse {
  answer: string;
  citations: Citation[];
}

export function RagWorkspace() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(
    null,
  );
  const [newProjectName, setNewProjectName] = useState("");
  const [isCreatingProject, setIsCreatingProject] = useState(false);

  const [documents, setDocuments] = useState<IndexedDocumentSummary[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [ragResult, setRagResult] = useState<RagResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchDocuments = useCallback(async (projectId: number) => {
    try {
      const res = await fetch(`/api/documents?projectId=${projectId}`);
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to load documents");
      }
      const data = (await res.json()) as {
        documents?: IndexedDocumentSummary[];
      };
      setDocuments(data.documents ?? []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load project documents",
      );
    }
  }, []);

  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch("/api/projects");
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to load projects");
      }
      const data = (await res.json()) as { projects?: ProjectRecord[] };
      const list = data.projects ?? [];
      setProjects(list);
      if (list.length > 0) {
        setSelectedProjectId((prev) => prev ?? list[0].id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load projects");
    }
  }, []);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    if (selectedProjectId !== null) {
      void fetchDocuments(selectedProjectId);
    } else {
      setDocuments([]);
    }
  }, [selectedProjectId, fetchDocuments]);

  const handleCreateProject = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = newProjectName.trim();
    if (!trimmed || isCreatingProject) return;

    setIsCreatingProject(true);
    setError(null);
    try {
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
      setProjects((prev) => [data.project!, ...prev]);
      setSelectedProjectId(data.project.id);
      setNewProjectName("");
      setRagResult(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setIsCreatingProject(false);
    }
  };

  const handleUpload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedFile || selectedProjectId === null || isUploading) return;

    setIsUploading(true);
    setError(null);
    setUploadStatus(null);

    try {
      const formData = new FormData();
      formData.append("projectId", String(selectedProjectId));
      formData.append("file", selectedFile);

      const res = await fetch("/api/documents/upload", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        documentName?: string;
        chunkCount?: number;
        insertedCount?: number;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error ?? "Upload failed");
      }

      setUploadStatus(
        `Indexed "${data.documentName}" (${data.insertedCount ?? data.chunkCount} chunks stored in pgvector).`,
      );
      setSelectedFile(null);
      const input = document.getElementById(
        "rag-file-input",
      ) as HTMLInputElement | null;
      if (input) input.value = "";
      await fetchDocuments(selectedProjectId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteDocument = async (documentName: string) => {
    if (selectedProjectId === null) return;
    setError(null);
    try {
      const params = new URLSearchParams({
        projectId: String(selectedProjectId),
        documentName,
      });
      const res = await fetch(`/api/documents?${params.toString()}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? "Failed to delete document");
      }
      await fetchDocuments(selectedProjectId);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to delete document",
      );
    }
  };

  const handleAsk = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || selectedProjectId === null || isAsking) return;

    setIsAsking(true);
    setError(null);

    try {
      const res = await fetch("/api/rag", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: selectedProjectId,
          question: trimmed,
        }),
      });
      const data = (await res.json()) as RagResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to run RAG query");
      }
      setRagResult({
        answer: data.answer,
        citations: data.citations ?? [],
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to query docs");
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <div className="space-y-4 w-full">
      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}
      <div className="grid w-full gap-6 lg:grid-cols-[340px_1fr]">
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">1. Project</CardTitle>
            <CardDescription className="text-xs">
              Documents and vector search are isolated per project.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-1.5">
              <Label htmlFor="project-select" className="text-xs">
                Active Project
              </Label>
              <select
                id="project-select"
                value={selectedProjectId ?? ""}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSelectedProjectId(Number.isInteger(val) && val > 0 ? val : null);
                  setRagResult(null);
                  setUploadStatus(null);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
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
            </div>

            <form onSubmit={handleCreateProject} className="flex gap-2">
              <Input
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="New project name..."
                className="h-8 text-xs"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={!newProjectName.trim() || isCreatingProject}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Create
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">2. Upload PDF / Markdown</CardTitle>
            <CardDescription className="text-xs">
              Extracts text, chunks (~1000 chars), embeds with Gemini
              Embedding (768d), and saves to pgvector.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleUpload} className="space-y-3">
              <Input
                id="rag-file-input"
                type="file"
                accept=".pdf,.md,.markdown,application/pdf,text/markdown"
                disabled={selectedProjectId === null || isUploading}
                onChange={(e) =>
                  setSelectedFile(e.target.files?.[0] ?? null)
                }
                className="text-xs"
              />
              <Button
                type="submit"
                className="w-full"
                disabled={
                  selectedProjectId === null || !selectedFile || isUploading
                }
              >
                {isUploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Extracting & Embedding...
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    Upload & Index
                  </>
                )}
              </Button>
            </form>

            {uploadStatus && (
              <p className="rounded-md border bg-muted/50 p-2 text-xs text-foreground">
                {uploadStatus}
              </p>
            )}

            <div className="space-y-2 pt-2 border-t">
              <p className="text-xs font-medium text-muted-foreground">
                Indexed Documents ({documents.length})
              </p>
              {documents.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No documents uploaded for this project yet.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {documents.map((doc) => (
                    <li
                      key={doc.documentName}
                      className="flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-medium truncate">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate">{doc.documentName}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {doc.chunkCount} chunk{doc.chunkCount === 1 ? "" : "s"}
                          {doc.pageNumbers.length > 0
                            ? ` · ${doc.pageNumbers.length} page${doc.pageNumbers.length === 1 ? "" : "s"}`
                            : doc.sections.length > 0
                              ? ` · ${doc.sections.length} section${doc.sections.length === 1 ? "" : "s"}`
                              : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete ${doc.documentName}`}
                        onClick={() => void handleDeleteDocument(doc.documentName)}
                        className="ml-2 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="flex flex-col">
        <CardHeader>
          <CardTitle className="text-base">
            3. Ask Your Project Documentation (RAG)
          </CardTitle>
          <CardDescription className="text-xs">
            Embeds your question with <code>RETRIEVAL_QUERY</code>, retrieves
            similar chunks from <code>match_document_chunks</code>, and answers
            strictly from context with citations (or refuses when uncovered).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex-1 space-y-4">
          <form onSubmit={handleAsk} className="flex gap-2">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                selectedProjectId === null
                  ? "Create or select a project first..."
                  : "Ask a question about your uploaded PDF or Markdown files..."
              }
              disabled={selectedProjectId === null || isAsking}
            />
            <Button
              type="submit"
              disabled={
                selectedProjectId === null || !question.trim() || isAsking
              }
            >
              {isAsking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Ask
            </Button>
          </form>

          {ragResult && (
            <div className="space-y-4 pt-2">
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Answer
                </p>
                <MarkdownRenderer content={ragResult.answer} />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Citations ({ragResult.citations.length})
                </p>
                {ragResult.citations.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No matching chunks met the similarity threshold — refused
                    without guessing.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {ragResult.citations.map((citation, idx) => (
                      <div
                        key={`${citation.documentName}-${idx}`}
                        className="rounded-md border p-3 text-xs space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">
                            {citation.documentName}
                          </span>
                          <Badge variant="secondary">
                            {citation.locationLabel}
                          </Badge>
                          <Badge variant="outline">
                            {Math.round(citation.similarity * 100)}% match
                          </Badge>
                        </div>
                        <p className="whitespace-pre-wrap text-muted-foreground leading-relaxed">
                          {citation.relevantText}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      </div>
    </div>
  );
}
