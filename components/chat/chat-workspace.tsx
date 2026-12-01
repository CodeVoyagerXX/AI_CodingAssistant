"use client";

import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { SourcesList } from "@/components/chat/sources-list";
import {
  CodeEditorWorkspace,
  type IncomingCode,
} from "@/components/editor/code-editor-workspace";
import { useProject } from "@/components/project-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AVAILABLE_MODELS, type ProviderId } from "@/lib/ai/models";
import type { ChatRecord } from "@/lib/chat/persistence";
import {
  prepareEditLastUserHistory,
  prepareRegenerateHistory,
  prependSystemInstruction,
  useChatStream,
  type UIMessage,
} from "@/lib/chat/use-chat-stream";
import type { Citation } from "@/lib/documents/rag";
import {
  Check,
  Code2,
  Copy,
  Flag,
  Link2,
  Link2Off,
  Loader2,
  MessageSquarePlus,
  PanelRightClose,
  Pencil,
  RotateCcw,
  Send,
  Share2,
  Square,
  ThumbsDown,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

const CODE_LANGUAGE_MAP: Record<string, { language: string; ext: string }> = {
  ts: { language: "typescript", ext: "ts" },
  tsx: { language: "typescript", ext: "tsx" },
  typescript: { language: "typescript", ext: "ts" },
  js: { language: "javascript", ext: "js" },
  jsx: { language: "javascript", ext: "jsx" },
  javascript: { language: "javascript", ext: "js" },
  py: { language: "python", ext: "py" },
  python: { language: "python", ext: "py" },
  sql: { language: "sql", ext: "sql" },
  json: { language: "json", ext: "json" },
  md: { language: "markdown", ext: "md" },
  markdown: { language: "markdown", ext: "md" },
};

type FeedbackKind = "thumbs_down" | "report";

export function ChatWorkspace() {
  const { selectedProjectId, selectedProject } = useProject();
  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [customInstructions, setCustomInstructions] = useState("");
  const [useProjectDocs, setUseProjectDocs] = useState(true);
  const [strictDocsOnly, setStrictDocsOnly] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<string>(
    AVAILABLE_MODELS[0].id,
  );
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [uiError, setUiError] = useState<string | null>(null);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [reporting, setReporting] = useState<{
    index: number;
    kind: FeedbackKind;
  } | null>(null);
  const [reportedStatus, setReportedStatus] = useState<Record<number, string>>(
    {},
  );
  const [renamingChatId, setRenamingChatId] = useState<number | null>(null);
  const [renameChatDraft, setRenameChatDraft] = useState("");
  const [codePanelOpen, setCodePanelOpen] = useState(false);
  // Mount the editor on first open, then keep it so hiding it keeps the code.
  const [codePanelMounted, setCodePanelMounted] = useState(false);
  const [incomingCode, setIncomingCode] = useState<IncomingCode | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharePanelOpen, setSharePanelOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const {
    isStreaming,
    streamingContent,
    streamingCitations,
    error: streamError,
    startStream,
    stop,
  } = useChatStream();

  const selectedModel = useMemo(
    () =>
      AVAILABLE_MODELS.find((m) => m.id === selectedModelId) ??
      AVAILABLE_MODELS[0],
    [selectedModelId],
  );
  const providerPreference: ProviderId = selectedModel.provider;

  const refreshChats = useCallback(async () => {
    try {
      const res = await fetch("/api/chats");
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        setUiError(err.error ?? `Failed to load chats (${res.status})`);
        return;
      }
      const data = (await res.json()) as { chats?: ChatRecord[] };
      setChats(data.chats ?? []);
    } catch {
      setUiError("Failed to load chat history");
    }
  }, []);

  const loadChat = useCallback(
    async (chatId: number, lastReplyCitations?: Citation[]) => {
      setIsLoadingChat(true);
      setUiError(null);
      setEditingIndex(null);
      try {
        const res = await fetch(`/api/chats/${chatId}`);
        if (!res.ok) {
          const err = (await res.json()) as { error?: string };
          throw new Error(err.error ?? "Failed to load chat");
        }
        const data = (await res.json()) as {
          chat: ChatRecord;
          messages: UIMessage[];
        };
        const loaded = data.messages ?? [];
        if (
          lastReplyCitations &&
          lastReplyCitations.length > 0 &&
          loaded.length > 0 &&
          loaded[loaded.length - 1].role === "assistant"
        ) {
          loaded[loaded.length - 1] = {
            ...loaded[loaded.length - 1],
            citations: lastReplyCitations,
          };
        }
        setActiveChatId(data.chat.id);
        setCustomInstructions(data.chat.custom_instructions ?? "");
        setMessages(loaded);
      } catch (err: unknown) {
        setUiError(err instanceof Error ? err.message : "Failed to load chat");
      } finally {
        setIsLoadingChat(false);
      }
    },
    [],
  );

  useEffect(() => {
    void refreshChats();
    try {
      const chatIdParam = Number(
        new URLSearchParams(window.location.search).get("chatId"),
      );
      if (Number.isInteger(chatIdParam) && chatIdParam > 0) {
        void loadChat(chatIdParam);
      }
    } catch {
      // Ignore invalid URL query params
    }
  }, [refreshChats, loadChat]);

  useEffect(() => {
    setSharePanelOpen(false);
    setShareCopied(false);
    if (activeChatId === null) {
      setShareUrl(null);
      return;
    }
    let active = true;
    fetch(`/api/chats/${activeChatId}/share`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { url?: string | null } | null) => {
        if (active) setShareUrl(data?.url ?? null);
      })
      .catch(() => {
        if (active) setShareUrl(null);
      });
    return () => {
      active = false;
    };
  }, [activeChatId]);

  const handleCreateShare = async () => {
    if (activeChatId === null || shareBusy) return;
    setShareBusy(true);
    setUiError(null);
    try {
      const res = await fetch(`/api/chats/${activeChatId}/share`, {
        method: "POST",
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error ?? "Failed to create share link");
      }
      setShareUrl(data.url);
      setSharePanelOpen(true);
    } catch (err: unknown) {
      setUiError(
        err instanceof Error ? err.message : "Failed to create share link",
      );
    } finally {
      setShareBusy(false);
    }
  };

  const handleRevokeShare = async () => {
    if (activeChatId === null || shareBusy) return;
    setShareBusy(true);
    setUiError(null);
    try {
      const res = await fetch(`/api/chats/${activeChatId}/share`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? "Failed to revoke share link");
      }
      setShareUrl(null);
      setShareCopied(false);
    } catch (err: unknown) {
      setUiError(
        err instanceof Error ? err.message : "Failed to revoke share link",
      );
    } finally {
      setShareBusy(false);
    }
  };

  const handleCopyShare = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 1500);
    } catch {
      // Clipboard API unavailable; the link is still visible to copy by hand
    }
  };

  const handleOpenCode = useCallback((code: string, lang: string) => {
    const mapped = CODE_LANGUAGE_MAP[lang.toLowerCase()];
    setIncomingCode({
      code,
      language: mapped?.language,
      fileName: `snippet.${mapped?.ext ?? "txt"}`,
      nonce: Date.now(),
    });
    setCodePanelOpen(true);
    setCodePanelMounted(true);
  }, []);

  const ensureChatId = async (): Promise<number | undefined> => {
    if (activeChatId !== null) return activeChatId;
    try {
      const res = await fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customInstructions: customInstructions.trim() || null,
        }),
      });
      if (!res.ok) return undefined;
      const data = (await res.json()) as { chat: ChatRecord };
      setActiveChatId(data.chat.id);
      setChats((prev) => [data.chat, ...prev]);
      return data.chat.id;
    } catch {
      return undefined;
    }
  };

  const handleNewChat = () => {
    if (isStreaming) stop();
    setActiveChatId(null);
    setMessages([]);
    setCustomInstructions("");
    setEditingIndex(null);
    setUiError(null);
  };

  const handleSaveCustomInstructions = async () => {
    if (activeChatId === null) return;
    try {
      const res = await fetch(`/api/chats/${activeChatId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customInstructions: customInstructions.trim() || null,
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to update instructions");
      }
    } catch (err: unknown) {
      setUiError(
        err instanceof Error ? err.message : "Failed to save instructions",
      );
    }
  };

  const handleDeleteChat = async (chatId: number) => {
    try {
      const res = await fetch(`/api/chats/${chatId}`, { method: "DELETE" });
      if (!res.ok) return;
      setChats((prev) => prev.filter((c) => c.id !== chatId));
      if (activeChatId === chatId) {
        handleNewChat();
      }
    } catch {
      // Ignore delete error
    }
  };

  const handleRenameChat = async (chatId: number) => {
    const trimmed = renameChatDraft.trim();
    if (!trimmed) {
      setRenamingChatId(null);
      return;
    }
    try {
      const res = await fetch(`/api/chats/${chatId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to rename chat");
      }
      const data = (await res.json()) as { chat: ChatRecord };
      setChats((prev) =>
        prev.map((c) => (c.id === chatId ? data.chat : c)),
      );
      setRenamingChatId(null);
    } catch (err: unknown) {
      setUiError(
        err instanceof Error ? err.message : "Failed to rename chat",
      );
    }
  };

  const runChatStream = async (
    nextHistory: UIMessage[],
    options: {
      chatId?: number;
      mode: "send" | "regenerate" | "edit";
      editMessageId?: number;
      editedContent?: string;
      regenerateFromMessageId?: number;
    },
  ) => {
    const messagesWithSystem = prependSystemInstruction(
      nextHistory,
      customInstructions,
    );

    const result = await startStream({
      chatId: options.chatId,
      projectId: selectedProjectId ?? undefined,
      useProjectDocs: selectedProjectId !== null && useProjectDocs,
      strictDocsOnly:
        selectedProjectId !== null && useProjectDocs && strictDocsOnly,
      mode: options.mode,
      messages: messagesWithSystem,
      model: selectedModel.id,
      providerPreference,
      customInstructions: customInstructions.trim() || undefined,
      editMessageId: options.editMessageId,
      editedContent: options.editedContent,
      regenerateFromMessageId: options.regenerateFromMessageId,
    });

    if (!result.aborted && result.content) {
      if (options.chatId !== undefined) {
        await loadChat(options.chatId, result.citations);
        await refreshChats();
      } else {
        setMessages([
          ...nextHistory,
          {
            role: "assistant",
            content: result.content,
            citations: result.citations,
          },
        ]);
      }
    }
  };

  const handleSend = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || isStreaming) return;

    setUiError(null);
    setPrompt("");

    const hadActiveChat = activeChatId !== null;
    const chatId = await ensureChatId();
    const nextHistory: UIMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(nextHistory);

    try {
      await runChatStream(nextHistory, { chatId, mode: "send" });
    } catch {
      // Clean up newly created empty chat row if the initial turn failed before streaming
      if (!hadActiveChat && chatId !== undefined && messages.length === 0) {
        void handleDeleteChat(chatId);
      }
    }
  };

  const handleReportAnswer = async (
    assistantIndex: number,
    kind: FeedbackKind,
  ) => {
    if (reporting !== null) return;
    const assistantMsg = messages[assistantIndex];
    if (!assistantMsg || assistantMsg.role !== "assistant") return;

    let userQuestion = "";
    for (let i = assistantIndex - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        userQuestion = messages[i].content;
        break;
      }
    }

    setReporting({ index: assistantIndex, kind });
    setUiError(null);

    try {
      const res = await fetch("/api/alerts/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: userQuestion || "Reported assistant response",
          answer: assistantMsg.content,
          chatId: activeChatId ?? undefined,
          messageId: assistantMsg.id,
          feedbackType: kind,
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
      const label = kind === "thumbs_down" ? "👎 Sent" : "Reported";
      setReportedStatus((prev) => ({
        ...prev,
        [assistantIndex]: data.slackSent
          ? `${label} (${sev} · Slack sent)`
          : `${label} (${sev} · saved for Slack retry)`,
      }));
    } catch (err: unknown) {
      setUiError(
        err instanceof Error ? err.message : "Failed to report answer",
      );
    } finally {
      setReporting(null);
    }
  };

  const handleRegenerate = async () => {
    if (isStreaming) return;
    setUiError(null);
    const prepared = prepareRegenerateHistory(messages);
    setMessages(prepared.messages);

    try {
      await runChatStream(prepared.messages, {
        chatId: activeChatId ?? undefined,
        mode: "regenerate",
        regenerateFromMessageId: prepared.regenerateFromMessageId,
      });
    } catch {
      // Handled by streamError
    }
  };

  const handleSaveEdit = async () => {
    const trimmed = editingDraft.trim();
    if (!trimmed || isStreaming) return;

    setUiError(null);
    setEditingIndex(null);
    const prepared = prepareEditLastUserHistory(messages, trimmed);
    setMessages(prepared.messages);

    try {
      await runChatStream(prepared.messages, {
        chatId: activeChatId ?? undefined,
        mode: "edit",
        editMessageId: prepared.editMessageId,
        editedContent: prepared.editedContent,
      });
    } catch {
      // Handled by streamError
    }
  };

  const lastUserIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") return i;
    }
    return -1;
  }, [messages]);

  const lastAssistantIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  }, [messages]);

  const combinedError = uiError ?? streamError;

  return (
    <div
      className={`grid w-full gap-4 ${
        codePanelOpen
          ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
          : "lg:grid-cols-[220px_1fr]"
      }`}
    >
      <Card
        className={`flex flex-col gap-3 p-3 h-[76vh] ${
          codePanelOpen ? "hidden" : ""
        }`}
      >
        <Button
          type="button"
          variant="outline"
          className="w-full justify-start"
          onClick={handleNewChat}
        >
          <MessageSquarePlus className="h-4 w-4" />
          New Chat
        </Button>

        <div className="flex-1 space-y-1 overflow-y-auto">
          {chats.length === 0 ? (
            <p className="px-2 py-4 text-xs text-muted-foreground">
              No saved chats yet.
            </p>
          ) : (
            chats.map((chat) => (
              <div
                key={chat.id}
                className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                  activeChatId === chat.id
                    ? "bg-accent font-medium text-accent-foreground"
                    : "hover:bg-muted"
                }`}
              >
                {renamingChatId === chat.id ? (
                  <div className="flex w-full items-center gap-1">
                    <Input
                      value={renameChatDraft}
                      onChange={(e) => setRenameChatDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleRenameChat(chat.id);
                        } else if (e.key === "Escape") {
                          setRenamingChatId(null);
                        }
                      }}
                      className="h-6 text-xs"
                      autoFocus
                    />
                    <button
                      type="button"
                      aria-label={`Save title for ${chat.title}`}
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => void handleRenameChat(chat.id)}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel rename"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => setRenamingChatId(null)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="flex-1 truncate text-left"
                      onClick={() => void loadChat(chat.id)}
                    >
                      {chat.title}
                    </button>
                    <div className="ml-1 flex items-center gap-1 opacity-60 group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label={`Rename ${chat.title}`}
                        className="hover:text-foreground"
                        onClick={() => {
                          setRenamingChatId(chat.id);
                          setRenameChatDraft(chat.title);
                        }}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${chat.title}`}
                        className="hover:text-destructive"
                        onClick={() => void handleDeleteChat(chat.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      </Card>

      <Card className="flex flex-col p-4 h-[76vh]">
        <div className="mb-3 space-y-2.5 border-b pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="truncate text-sm font-medium">
              {activeChatId !== null
                ? (chats.find((c) => c.id === activeChatId)?.title ?? "Chat")
                : "New chat"}
            </p>
            <div className="flex items-center gap-1.5">
              {codePanelOpen && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={handleNewChat}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  New
                </Button>
              )}
              <Button
                type="button"
                variant={shareUrl ? "secondary" : "outline"}
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={activeChatId === null || shareBusy}
                title={
                  activeChatId === null
                    ? "Send a message first to share this chat"
                    : "Share a read-only link"
                }
                onClick={() =>
                  shareUrl
                    ? setSharePanelOpen((v) => !v)
                    : void handleCreateShare()
                }
              >
                {shareBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Share2 className="h-3.5 w-3.5" />
                )}
                {shareUrl ? "Shared" : "Share"}
              </Button>
              <Button
                type="button"
                variant={codePanelOpen ? "secondary" : "outline"}
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  setCodePanelOpen((v) => !v);
                  setCodePanelMounted(true);
                }}
              >
                {codePanelOpen ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <Code2 className="h-3.5 w-3.5" />
                )}
                {codePanelOpen ? "Hide code" : "Code panel"}
              </Button>
            </div>
          </div>

          {sharePanelOpen && shareUrl && (
            <div className="space-y-1.5 rounded-md border bg-muted/40 p-2.5 text-xs">
              <p className="flex items-center gap-1.5 font-medium">
                <Link2 className="h-3.5 w-3.5" />
                Anyone with this link can read this chat (no login, read-only).
              </p>
              <div className="flex gap-1.5">
                <Input
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-7 font-mono text-[11px]"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  onClick={() => void handleCopyShare()}
                >
                  {shareCopied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {shareCopied ? "Copied" : "Copy"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="h-7 px-2 text-xs"
                  disabled={shareBusy}
                  onClick={() => void handleRevokeShare()}
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  Revoke
                </Button>
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-[1fr_210px]">
            <div className="grid gap-1">
              <Label htmlFor="custom-instructions" className="text-xs">
                Custom Instructions
              </Label>
              <Input
                id="custom-instructions"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                onBlur={() => void handleSaveCustomInstructions()}
                placeholder="e.g. Answer concisely with TypeScript examples"
                className="h-8 text-xs"
              />
            </div>

            <div className="grid gap-1">
              <Label htmlFor="model-picker" className="text-xs">
                Model Picker (Primary)
              </Label>
              <select
                id="model-picker"
                value={selectedModelId}
                onChange={(e) => setSelectedModelId(e.target.value)}
                disabled={isStreaming}
                className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {AVAILABLE_MODELS.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={useProjectDocs}
                disabled={selectedProjectId === null || isStreaming}
                onCheckedChange={(checked) =>
                  setUseProjectDocs(Boolean(checked))
                }
              />
              <span>
                Use project docs (RAG)
                {selectedProject ? (
                  <Badge variant="outline" className="ml-1.5 text-[10px]">
                    {selectedProject.name}
                  </Badge>
                ) : null}
              </span>
            </label>

            {useProjectDocs && selectedProjectId !== null && (
              <label className="flex items-center gap-2 cursor-pointer text-muted-foreground">
                <Checkbox
                  checked={strictDocsOnly}
                  disabled={isStreaming}
                  onCheckedChange={(checked) =>
                    setStrictDocsOnly(Boolean(checked))
                  }
                />
                <span>Strict docs-only (refuse if uncovered)</span>
              </label>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {isLoadingChat ? (
            <p className="text-xs text-muted-foreground">Loading chat...</p>
          ) : messages.length === 0 && !isStreaming ? (
            <div className="flex h-full items-center justify-center text-center text-sm text-muted-foreground">
              {selectedProject
                ? `Ask a question about ${selectedProject.name} documentation or start coding.`
                : "Ask a question or paste code to start chatting."}
            </div>
          ) : (
            messages.map((message, index) => {
              const isUser = message.role === "user";
              const isLastUser = index === lastUserIndex;
              const isLastAssistant = index === lastAssistantIndex;

              return (
                <div
                  key={`${message.id ?? "local"}-${index}`}
                  className={`flex flex-col gap-1.5 ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-lg px-3.5 py-2.5 ${
                      isUser
                        ? "bg-primary text-primary-foreground"
                        : "border bg-card text-card-foreground"
                    }`}
                  >
                    {editingIndex === index ? (
                      <div className="flex flex-col gap-2 min-w-[260px]">
                        <textarea
                          value={editingDraft}
                          onChange={(e) => setEditingDraft(e.target.value)}
                          rows={3}
                          className="w-full rounded border bg-background p-2 text-xs text-foreground"
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setEditingIndex(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-foreground"
                            onClick={() => void handleSaveEdit()}
                          >
                            Save & Resend
                          </Button>
                        </div>
                      </div>
                    ) : isUser ? (
                      <p className="whitespace-pre-wrap text-sm">
                        {message.content}
                      </p>
                    ) : (
                      <>
                        <MarkdownRenderer
                          content={message.content}
                          onOpenCode={handleOpenCode}
                        />
                        <SourcesList citations={message.citations} />
                      </>
                    )}
                  </div>

                  {!isStreaming && editingIndex !== index && (
                    <div className="flex gap-2">
                      {isLastUser && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs text-muted-foreground"
                          onClick={() => {
                            setEditingIndex(index);
                            setEditingDraft(message.content);
                          }}
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </Button>
                      )}
                      {isLastAssistant && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs text-muted-foreground"
                          onClick={() => void handleRegenerate()}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Regenerate
                        </Button>
                      )}
                      {!isUser && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label="Thumbs down: this answer is wrong"
                            title="Thumbs down: this answer is wrong"
                            disabled={
                              reporting !== null ||
                              Boolean(reportedStatus[index])
                            }
                            className="h-6 px-2 text-xs text-muted-foreground"
                            onClick={() =>
                              void handleReportAnswer(index, "thumbs_down")
                            }
                          >
                            {reporting?.index === index &&
                            reporting.kind === "thumbs_down" ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ThumbsDown className="h-3 w-3" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={
                              reporting !== null ||
                              Boolean(reportedStatus[index])
                            }
                            className="h-6 px-2 text-xs text-muted-foreground"
                            onClick={() =>
                              void handleReportAnswer(index, "report")
                            }
                          >
                            {reporting?.index === index &&
                            reporting.kind === "report" ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Flag className="h-3 w-3" />
                            )}
                            Report
                          </Button>
                          {reportedStatus[index] && (
                            <span className="self-center text-[11px] text-muted-foreground">
                              {reportedStatus[index]}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isStreaming && (
            <div className="flex flex-col items-start gap-1.5">
              <div className="max-w-[85%] rounded-lg border bg-card px-3.5 py-2.5 text-card-foreground">
                <MarkdownRenderer
                  content={streamingContent || "Thinking..."}
                />
                <SourcesList citations={streamingCitations} />
              </div>
            </div>
          )}
        </div>

        {combinedError && (
          <p className="mt-2 text-xs text-destructive">{combinedError}</p>
        )}

        <form onSubmit={handleSend} className="mt-3 flex gap-2 border-t pt-3">
          <Input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about your project docs or code..."
            disabled={isStreaming}
          />
          {isStreaming ? (
            <Button type="button" variant="destructive" onClick={stop}>
              <Square className="h-4 w-4" />
              Stop
            </Button>
          ) : (
            <Button type="submit" disabled={!prompt.trim()}>
              <Send className="h-4 w-4" />
              Send
            </Button>
          )}
        </form>
      </Card>

      {codePanelMounted && (
        <div className={codePanelOpen ? "min-w-0" : "hidden"}>
          <CodeEditorWorkspace incoming={incomingCode} compact />
        </div>
      )}
    </div>
  );
}
