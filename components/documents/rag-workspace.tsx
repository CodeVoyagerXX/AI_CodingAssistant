"use client";

import type { IndexedDocumentSummary } from "@/app/api/documents/route";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { useProject } from "@/components/project-context";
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
  Check,
  FileText,
  Flag,
  FolderPlus,
  Loader2,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

interface RagResponse {
  answer: string;
  citations: Citation[];
}

export function RagWorkspace() {
  const {
    projects,
    selectedProjectId,
    selectedProject,
    setSelectedProjectId,
    createProject,
    renameProject,
    deleteProject,
    projectError,
  } = useProject();

  const [newProjectName, setNewProjectName] = useState("");
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [isRenamingProject, setIsRenamingProject] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeleteProject, setConfirmDeleteProject] = useState(false);
  const [isMutatingProject, setIsMutatingProject] = useState(false);
  const [deletingDocName, setDeletingDocName] = useState<string | null>(null);

  const [documents, setDocuments] = useState<IndexedDocumentSummary[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [ragResult, setRagResult] = useState<RagResponse | null>(null);
  const [isReporting, setIsReporting] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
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
      await createProject(trimmed);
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

  const handleRenameProject = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedProject || !renameDraft.trim() || isMutatingProject) return;
    setIsMutatingProject(true);
    setError(null);
    try {
      await renameProject(selectedProject.id, renameDraft);
      setIsRenamingProject(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to rename project");
    } finally {
      setIsMutatingProject(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!selectedProject || isMutatingProject) return;
    setIsMutatingProject(true);
    setError(null);
    try {
      await deleteProject(selectedProject.id);
      setConfirmDeleteProject(false);
      setRagResult(null);
      setUploadStatus(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete project");
    } finally {
      setIsMutatingProject(false);
    }
  };

  const handleDeleteDocument = async (documentName: string) => {
    if (selectedProjectId === null || deletingDocName) return;
    setDeletingDocName(documentName);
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
    } finally {
      setDeletingDocName(null);
    }
  };

  const handleAsk = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || selectedProjectId === null || isAsking) return;

    setIsAsking(true);
    setError(null);
    setReportNotice(null);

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

  const handleReportRagAnswer = async () => {
    if (!ragResult || !question.trim() || isReporting) return;
    setIsReporting(true);
    setError(null);
    try {
      const res = await fetch("/api/alerts/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: question.trim(),
          answer: ragResult.answer,
        }),
      });
      const data = (await res.json()) as {
        alert?: { severity?: string };
        slackSent?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to report answer");
      }
      const sev = data.alert?.severity ?? "medium";
      setReportNotice(
        data.slackSent
          ? `Reported (${sev} · Slack sent)`
          : `Reported (${sev} · saved for Slack retry)`,
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to report answer",
      );
    } finally {
      setIsReporting(false);
    }
  };

  const displayedError = error ?? projectError;

  return (
    <div className="space-y-4 w-full">
      {displayedError && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {displayedError}
        </div>
      )}

      <div className="grid w-full gap-6 lg:grid-cols-[330px_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">1. Project</CardTitle>
              <CardDescription className="text-xs">
                Shared across Documents, AI Chat, and Code Assistant.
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
                    setSelectedProjectId(
                      Number.isInteger(val) && val > 0 ? val : null,
                    );
                    setRagResult(null);
                    setUploadStatus(null);
                    setIsRenamingProject(false);
                    setConfirmDeleteProject(false);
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

              {selectedProject && !isRenamingProject && !confirmDeleteProject && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => {
                      setRenameDraft(selectedProject.name);
                      setIsRenamingProject(true);
                    }}
                  >
                    <Pencil className="h-3 w-3" />
                    Rename
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    onClick={() => setConfirmDeleteProject(true)}
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </Button>
                </div>
              )}

              {selectedProject && isRenamingProject && (
                <form
                  onSubmit={handleRenameProject}
                  className="flex items-center gap-1.5"
                >
                  <Input
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    placeholder="New project name"
                    className="h-7 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="default"
                    disabled={!renameDraft.trim() || isMutatingProject}
                    className="h-7 px-2 text-xs"
                  >
                    <Check className="h-3 w-3" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setIsRenamingProject(false)}
                    className="h-7 px-2 text-xs"
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </form>
              )}

              {selectedProject && confirmDeleteProject && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs space-y-2">
                  <p className="text-destructive">
                    Delete <strong>{selectedProject.name}</strong> and all its
                    indexed chunks?
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={isMutatingProject}
                      onClick={() => void handleDeleteProject()}
                      className="h-7 px-2 text-xs"
                    >
                      {isMutatingProject ? "Deleting..." : "Confirm Delete"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isMutatingProject}
                      onClick={() => setConfirmDeleteProject(false)}
                      className="h-7 px-2 text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateProject} className="flex gap-2">
                <Input
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="e.g. Payments API"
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
              <CardTitle className="text-base">
                2. Upload PDF / Markdown
              </CardTitle>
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

              <div className="space-y-2 border-t pt-2">
                <p className="text-xs font-medium text-muted-foreground">
                  Indexed Documents ({documents.length})
                </p>
                {documents.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No documents uploaded for{" "}
                    {selectedProject?.name ?? "this project"} yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {documents.map((doc) => (
                      <li
                        key={doc.documentName}
                        className="flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 truncate font-medium">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">{doc.documentName}</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {doc.chunkCount} chunk
                            {doc.chunkCount === 1 ? "" : "s"}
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
                          onClick={() =>
                            void handleDeleteDocument(doc.documentName)
                          }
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
              3. Ask{" "}
              {selectedProject
                ? `${selectedProject.name} Documentation`
                : "Your Project Documentation"}{" "}
              (RAG)
            </CardTitle>
            <CardDescription className="text-xs">
              Embeds your question with <code>RETRIEVAL_QUERY</code>, retrieves
              similar chunks from <code>match_document_chunks</code>, and
              answers strictly from context with citations.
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
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Answer
                    </p>
                    <div className="flex items-center gap-2">
                      {reportNotice && (
                        <span className="text-[11px] text-muted-foreground">
                          {reportNotice}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isReporting}
                        className="h-6 px-2 text-xs text-muted-foreground"
                        onClick={() => void handleReportRagAnswer()}
                      >
                        {isReporting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Flag className="h-3 w-3" />
                        )}
                        Report
                      </Button>
                    </div>
                  </div>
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
                          className="space-y-1.5 rounded-md border p-3 text-xs"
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
                          <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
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
