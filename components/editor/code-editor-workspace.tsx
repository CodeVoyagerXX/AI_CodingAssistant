"use client";

import type { CodeVersionRecord } from "@/app/api/editor/versions/route";
import { useProject } from "@/components/project-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Citation } from "@/lib/documents/rag";
import {
  MAX_EDITOR_LINES,
  applyEdits,
  type StructuredEdit,
} from "@/lib/editor/edits";
import Editor, { DiffEditor, type OnMount } from "@monaco-editor/react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  Sparkles,
  TextSelect,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const LANGUAGE_OPTIONS = [
  { id: "typescript", label: "TypeScript", ext: "ts" },
  { id: "javascript", label: "JavaScript", ext: "js" },
  { id: "python", label: "Python", ext: "py" },
  { id: "sql", label: "SQL", ext: "sql" },
  { id: "json", label: "JSON", ext: "json" },
  { id: "markdown", label: "Markdown", ext: "md" },
] as const;

const DEFAULT_CODE = `export async function createOrder(order: { id: string; total: number }) {
  return api.charge(order.total);
}
`;

function detectLanguageFromFilename(filename: string): string | null {
  const ext = filename.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "ts":
    case "tsx":
      return "typescript";
    case "js":
    case "jsx":
      return "javascript";
    case "py":
      return "python";
    case "sql":
      return "sql";
    case "json":
      return "json";
    case "md":
    case "markdown":
      return "markdown";
    default:
      return null;
  }
}

/** Code pushed into the editor from elsewhere (e.g. "Open in editor" on a chat reply). */
export interface IncomingCode {
  code: string;
  language?: string;
  fileName?: string;
  /** Changes on every push so the same snippet can be opened twice. */
  nonce: number;
}

interface LineSelection {
  startLine: number;
  endLine: number;
}

interface PendingDiffState {
  baseCode: string;
  explanation: string;
  providerUsed: string;
  edits: StructuredEdit[];
  decisions: Array<"accepted" | "rejected">;
  sources: Citation[];
  selection: LineSelection | null;
}

export function CodeEditorWorkspace({
  incoming,
  compact = false,
}: {
  incoming?: IncomingCode | null;
  compact?: boolean;
} = {}) {
  const { resolvedTheme } = useTheme();
  const monacoTheme = resolvedTheme === "dark" ? "vs-dark" : "light";
  const { selectedProjectId, selectedProject } = useProject();

  const [code, setCode] = useState(DEFAULT_CODE);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [savedVersions, setSavedVersions] = useState<CodeVersionRecord[]>([]);
  const [currentVersionNumber, setCurrentVersionNumber] = useState<
    number | null
  >(null);
  const [language, setLanguage] = useState("typescript");
  const [fileName, setFileName] = useState("snippet.ts");
  const [prompt, setPrompt] = useState("Fix this error");
  const [useProjectDocs, setUseProjectDocs] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSavingVersion, setIsSavingVersion] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [pendingDiff, setPendingDiff] = useState<PendingDiffState | null>(null);
  const [selection, setSelection] = useState<LineSelection | null>(null);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const editorHeight = compact ? "56vh" : "480px";

  const lineCount = useMemo(() => code.split(/\r?\n/).length, [code]);
  const exceedsLineLimit = lineCount > MAX_EDITOR_LINES;

  const loadLatestSavedVersion = useCallback(async (targetFile: string) => {
    try {
      const res = await fetch(
        `/api/editor/versions?fileName=${encodeURIComponent(targetFile)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        version?: CodeVersionRecord | null;
        versions?: CodeVersionRecord[];
      };
      setSavedVersions(data.versions ?? []);
      if (data.version) {
        setCurrentVersionNumber(data.version.version_number);
      } else {
        setCurrentVersionNumber(null);
      }
    } catch {
      // Non-fatal if code_versions table is not created yet
    }
  }, []);

  useEffect(() => {
    void loadLatestSavedVersion(fileName);
  }, [fileName, loadLatestSavedVersion]);

  const codeRef = useRef(code);
  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  const lastIncomingNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!incoming || incoming.nonce === lastIncomingNonce.current) return;
    lastIncomingNonce.current = incoming.nonce;
    const previous = codeRef.current;
    setUndoStack((stack) => [...stack, previous]);
    setCode(incoming.code);
    if (incoming.language) setLanguage(incoming.language);
    if (incoming.fileName) setFileName(incoming.fileName);
    setPendingDiff(null);
    setSelection(null);
    setError(null);
    setErrorDetails([]);
    setInfoMessage("Opened code from the chat reply.");
  }, [incoming]);

  const handleEditorMount: OnMount = (editor) => {
    editorRef.current = editor;
    editor.onDidChangeCursorSelection((e) => {
      const sel = e.selection;
      if (sel.isEmpty()) {
        setSelection(null);
        return;
      }
      // A selection ending at column 1 of the next line doesn't include that line.
      const endLine =
        sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber
          ? sel.endLineNumber - 1
          : sel.endLineNumber;
      setSelection({ startLine: sel.startLineNumber, endLine });
    });
  };

  const clearSelection = () => {
    const editor = editorRef.current;
    if (editor) {
      const pos = editor.getPosition();
      if (pos) editor.setSelection({
        startLineNumber: pos.lineNumber,
        startColumn: pos.column,
        endLineNumber: pos.lineNumber,
        endColumn: pos.column,
      });
    }
    setSelection(null);
  };

  const previewModifiedCode = useMemo(() => {
    if (!pendingDiff) return code;
    const acceptedEdits = pendingDiff.edits.filter(
      (_, index) => pendingDiff.decisions[index] === "accepted",
    );
    return applyEdits(pendingDiff.baseCode, acceptedEdits);
  }, [pendingDiff, code]);

  const acceptedCount = useMemo(
    () =>
      pendingDiff
        ? pendingDiff.decisions.filter((d) => d === "accepted").length
        : 0,
    [pendingDiff],
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setUndoStack((prev) => [...prev, code]);
    setCode(text);
    setFileName(file.name);
    setSelection(null);
    const detected = detectLanguageFromFilename(file.name);
    if (detected) setLanguage(detected);
    setPendingDiff(null);
    setError(null);
    setErrorDetails([]);
    setInfoMessage(null);
  };

  const handleSuggestEdits = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!code.trim() || !prompt.trim() || isGenerating) return;

    if (exceedsLineLimit) {
      setError(
        `File exceeds the ${MAX_EDITOR_LINES}-line limit (${lineCount} lines). Please select or paste a smaller portion.`,
      );
      return;
    }

    setIsGenerating(true);
    setError(null);
    setErrorDetails([]);
    setInfoMessage(null);

    try {
      const res = await fetch("/api/editor/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          prompt,
          language,
          projectId:
            selectedProjectId !== null && useProjectDocs
              ? selectedProjectId
              : undefined,
          useProjectDocs: selectedProjectId !== null && useProjectDocs,
          selection: selection ?? undefined,
        }),
      });

      const data = (await res.json()) as {
        explanation?: string;
        edits?: StructuredEdit[];
        providerUsed?: string;
        sources?: Citation[];
        error?: string;
        details?: string[];
      };

      if (!res.ok) {
        setErrorDetails(Array.isArray(data.details) ? data.details : []);
        throw new Error(data.error ?? "Failed to generate edits");
      }

      const edits = data.edits ?? [];
      if (edits.length === 0) {
        setInfoMessage(
          data.explanation
            ? `AI believes no changes are needed. (${data.explanation})`
            : "AI believes no changes are needed.",
        );
        return;
      }

      setPendingDiff({
        baseCode: code,
        explanation: data.explanation ?? "",
        providerUsed: data.providerUsed ?? "gemini",
        edits,
        decisions: edits.map(() => "accepted"),
        sources: data.sources ?? [],
        selection,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate edits");
    } finally {
      setIsGenerating(false);
    }
  };

  const toggleEditDecision = (
    index: number,
    decision: "accepted" | "rejected",
  ) => {
    setPendingDiff((prev) => {
      if (!prev) return null;
      const nextDecisions = [...prev.decisions];
      nextDecisions[index] = decision;
      return { ...prev, decisions: nextDecisions };
    });
  };

  const handleCommitDiff = async () => {
    if (!pendingDiff || isSavingVersion) return;
    if (acceptedCount === 0) {
      setPendingDiff(null);
      return;
    }

    setIsSavingVersion(true);
    setError(null);
    setInfoMessage(null);

    // Save one version per accepted change, applied cumulatively, so each
    // change can be undone on its own (v1 = original, then +1 per change).
    const acceptedEdits = pendingDiff.edits.filter(
      (_, index) => pendingDiff.decisions[index] === "accepted",
    );
    const baseCode = pendingDiff.baseCode;
    let lastSaved: CodeVersionRecord | undefined;
    let savedCount = 0;

    try {
      for (let i = 0; i < acceptedEdits.length; i++) {
        const before = applyEdits(baseCode, acceptedEdits.slice(0, i));
        const after = applyEdits(baseCode, acceptedEdits.slice(0, i + 1));
        const res = await fetch("/api/editor/versions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName,
            content: after,
            baseContent: before,
          }),
        });
        const data = (await res.json()) as {
          version?: CodeVersionRecord;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error ?? "Failed to save version");
        }
        lastSaved = data.version;
        savedCount++;
      }

      setUndoStack((prev) => [...prev, baseCode]);
      setCode(previewModifiedCode);
      setPendingDiff(null);
      setSelection(null);
      if (lastSaved) {
        setCurrentVersionNumber(lastSaved.version_number);
        void loadLatestSavedVersion(fileName);
        setInfoMessage(
          savedCount === 1
            ? `Saved ${fileName} v${lastSaved.version_number} in Supabase.`
            : `Saved ${savedCount} versions of ${fileName} (one per accepted change), now at v${lastSaved.version_number}.`,
        );
      }
    } catch (err: unknown) {
      setUndoStack((prev) => [...prev, baseCode]);
      setCode(previewModifiedCode);
      setPendingDiff(null);
      setSelection(null);
      if (savedCount > 0) void loadLatestSavedVersion(fileName);
      setError(
        `Applied changes locally, but saving versions in Supabase failed after ${savedCount} of ${acceptedEdits.length}: ${
          err instanceof Error ? err.message : "unknown error"
        }`,
      );
    } finally {
      setIsSavingVersion(false);
    }
  };

  const handleUndo = async () => {
    if (isUndoing) return;
    setError(null);
    setInfoMessage(null);

    if (currentVersionNumber !== null && currentVersionNumber > 1) {
      setIsUndoing(true);
      try {
        const params = new URLSearchParams({
          fileName,
          beforeVersion: String(currentVersionNumber),
        });
        const res = await fetch(`/api/editor/versions?${params.toString()}`);
        const data = (await res.json()) as {
          version?: CodeVersionRecord | null;
          error?: string;
        };
        if (res.ok && data.version) {
          setCode(data.version.content);
          setCurrentVersionNumber(data.version.version_number);
          setPendingDiff(null);
          setInfoMessage(
            `Reverted ${fileName} to saved version v${data.version.version_number}.`,
          );
          return;
        }
      } catch {
        // Fall through to local undo stack
      } finally {
        setIsUndoing(false);
      }
    }

    if (undoStack.length > 0) {
      const previous = undoStack[undoStack.length - 1];
      setUndoStack((prev) => prev.slice(0, -1));
      setCode(previous);
      setPendingDiff(null);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        pendingDiff ? previewModifiedCode : code,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDownload = () => {
    const content = pendingDiff ? previewModifiedCode : code;
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName || "code.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  const canUndo =
    undoStack.length > 0 ||
    (currentVersionNumber !== null && currentVersionNumber > 1);

  return (
    <div className="space-y-4 w-full">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">Code Assistant</CardTitle>
              <Badge variant="outline" className="font-mono text-[11px]">
                {fileName}
              </Badge>
              {currentVersionNumber !== null && (
                <Badge variant="secondary" className="text-[11px]">
                  v{currentVersionNumber}
                </Badge>
              )}
              <Badge
                variant={exceedsLineLimit ? "destructive" : "outline"}
                className="text-[11px]"
              >
                {lineCount} / {MAX_EDITOR_LINES} lines
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="editor-language" className="sr-only">
                Language
              </Label>
              <select
                id="editor-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                disabled={Boolean(pendingDiff)}
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs shadow-sm"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium shadow-sm hover:bg-accent">
                <Upload className="h-3.5 w-3.5" />
                Upload File
                <input
                  type="file"
                  accept=".ts,.tsx,.js,.jsx,.py,.sql,.json,.md,.txt"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
              </label>

              {savedVersions.length > 0 && (
                <select
                  aria-label="Saved version history"
                  value={currentVersionNumber ?? ""}
                  disabled={Boolean(pendingDiff)}
                  onChange={(e) => {
                    const verNum = Number(e.target.value);
                    const matched = savedVersions.find(
                      (v) => v.version_number === verNum,
                    );
                    if (matched) {
                      setUndoStack((prev) => [...prev, code]);
                      setCode(matched.content);
                      setCurrentVersionNumber(matched.version_number);
                      setInfoMessage(
                        `Loaded ${fileName} version v${matched.version_number}.`,
                      );
                    }
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs shadow-sm"
                >
                  {savedVersions.map((v) => (
                    <option key={v.id} value={v.version_number}>
                      v{v.version_number} (
                      {new Date(v.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      )
                    </option>
                  ))}
                </select>
              )}

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleUndo()}
                disabled={!canUndo || isUndoing}
              >
                {isUndoing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Undo2 className="h-3.5 w-3.5" />
                )}
                Undo
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCopy()}
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDownload}
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="space-y-2">
            <form onSubmit={handleSuggestEdits} className="flex gap-2">
              <Input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  selection
                    ? `What should change in lines ${selection.startLine}–${selection.endLine}? e.g. "make this async"`
                    : "Fix this error, or select lines first and say \"make this async\""
                }
                disabled={isGenerating || Boolean(pendingDiff)}
              />
              <Button
                type="submit"
                disabled={
                  !code.trim() ||
                  !prompt.trim() ||
                  isGenerating ||
                  exceedsLineLimit ||
                  Boolean(pendingDiff)
                }
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Suggest Edits
                  </>
                )}
              </Button>
            </form>

            {selection && !pendingDiff && (
              <div className="flex items-center gap-2 text-xs">
                <Badge variant="secondary" className="gap-1">
                  <TextSelect className="h-3 w-3" />
                  Lines {selection.startLine}–{selection.endLine} selected
                </Badge>
                <span className="text-muted-foreground">
                  Edits will be limited to these lines.
                </span>
                <button
                  type="button"
                  className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  onClick={clearSelection}
                >
                  Use whole file
                </button>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <Checkbox
                checked={useProjectDocs}
                disabled={selectedProjectId === null || Boolean(pendingDiff)}
                onCheckedChange={(checked) =>
                  setUseProjectDocs(Boolean(checked))
                }
              />
              <span>
                Use project documentation as context
                {selectedProject ? (
                  <Badge variant="outline" className="ml-1.5 text-[10px]">
                    {selectedProject.name}
                  </Badge>
                ) : null}
              </span>
            </label>
          </div>

          {exceedsLineLimit && (
            <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              File exceeds the {MAX_EDITOR_LINES}-line limit ({lineCount} lines).
              Please select or paste a smaller portion before requesting AI
              edits.
            </p>
          )}

          {infoMessage && (
            <div className="rounded-md border bg-muted/50 px-3 py-2 text-xs text-foreground">
              {infoMessage}
            </div>
          )}

          {error && (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
              <p className="font-medium">{error}</p>
              {errorDetails.length > 0 && (
                <ul className="list-disc pl-4">
                  {errorDetails.map((detail, idx) => (
                    <li key={idx}>{detail}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {pendingDiff ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 p-3 text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">AI Explanation</span>
                    <Badge variant="outline">{pendingDiff.providerUsed}</Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {pendingDiff.explanation}
                  </p>
                  {pendingDiff.selection && (
                    <p className="text-[11px] text-muted-foreground">
                      Scoped to lines {pendingDiff.selection.startLine}–
                      {pendingDiff.selection.endLine}
                    </p>
                  )}
                  {pendingDiff.sources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
                      <span className="font-medium">Docs used:</span>
                      {Array.from(
                        new Set(
                          pendingDiff.sources.map((s) => s.documentName),
                        ),
                      ).map((docName) => (
                        <Badge
                          key={docName}
                          variant="secondary"
                          className="text-[10px]"
                        >
                          {docName}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSavingVersion}
                    onClick={() => {
                      setPendingDiff(null);
                      setSelection(null);
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                    Discard Diff
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSavingVersion}
                    onClick={() => void handleCommitDiff()}
                  >
                    {isSavingVersion ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Apply {acceptedCount} Accepted Change
                    {acceptedCount === 1 ? "" : "s"}
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                {pendingDiff.edits.map((edit, index) => {
                  const decision = pendingDiff.decisions[index];
                  return (
                    <div
                      key={`${edit.startLine}-${edit.endLine}-${index}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">
                          Lines {edit.startLine}–{edit.endLine}
                        </Badge>
                        <code className="max-w-md truncate font-mono text-muted-foreground">
                          {edit.replacement.split(/\r?\n/)[0]}
                        </code>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            decision === "accepted" ? "default" : "outline"
                          }
                          onClick={() => toggleEditDecision(index, "accepted")}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Accept
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            decision === "rejected" ? "destructive" : "outline"
                          }
                          onClick={() => toggleEditDecision(index, "rejected")}
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="overflow-hidden rounded-md border">
                <DiffEditor
                  height={editorHeight}
                  language={language}
                  original={pendingDiff.baseCode}
                  modified={previewModifiedCode}
                  theme={monacoTheme}
                  options={{
                    readOnly: true,
                    renderSideBySide: !compact,
                    minimap: { enabled: false },
                    automaticLayout: true,
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-md border">
              <Editor
                height={editorHeight}
                language={language}
                value={code}
                theme={monacoTheme}
                onMount={handleEditorMount}
                onChange={(val) => setCode(val ?? "")}
                options={{
                  minimap: { enabled: false },
                  fontSize: 13,
                  automaticLayout: true,
                }}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
