"use client";

import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import {
  MessageSquarePlus,
  Pencil,
  RotateCcw,
  Send,
  Square,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

export function ChatWorkspace() {
  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [customInstructions, setCustomInstructions] = useState("");
  const [selectedModelId, setSelectedModelId] = useState<string>(
    AVAILABLE_MODELS[0].id,
  );
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [uiError, setUiError] = useState<string | null>(null);
  const [isLoadingChat, setIsLoadingChat] = useState(false);

  const { isStreaming, streamingContent, error: streamError, startStream, stop } =
    useChatStream();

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

  const loadChat = useCallback(async (chatId: number) => {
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
      setActiveChatId(data.chat.id);
      setCustomInstructions(data.chat.custom_instructions ?? "");
      setMessages(data.messages ?? []);
    } catch (err: unknown) {
      setUiError(err instanceof Error ? err.message : "Failed to load chat");
    } finally {
      setIsLoadingChat(false);
    }
  }, []);

  useEffect(() => {
    void refreshChats();
  }, [refreshChats]);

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
        await loadChat(options.chatId);
        await refreshChats();
      } else {
        setMessages([
          ...nextHistory,
          { role: "assistant", content: result.content },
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

    const chatId = await ensureChatId();
    const nextHistory: UIMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(nextHistory);

    try {
      await runChatStream(nextHistory, { chatId, mode: "send" });
    } catch {
      // Handled by streamError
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
    <div className="grid w-full gap-4 md:grid-cols-[240px_1fr]">
      <Card className="flex flex-col gap-3 p-3 h-[75vh]">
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
                <button
                  type="button"
                  className="flex-1 truncate text-left"
                  onClick={() => void loadChat(chat.id)}
                >
                  {chat.title}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${chat.title}`}
                  className="ml-1 opacity-60 hover:text-destructive hover:opacity-100"
                  onClick={() => void handleDeleteChat(chat.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card className="flex flex-col p-4 h-[75vh]">
        <div className="mb-3 grid gap-3 border-b pb-3 sm:grid-cols-[1fr_220px]">
          <div className="grid gap-1">
            <Label htmlFor="custom-instructions" className="text-xs">
              Custom Instructions
            </Label>
            <div className="flex gap-2">
              <Input
                id="custom-instructions"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                onBlur={() => void handleSaveCustomInstructions()}
                placeholder="e.g. Answer concisely with TypeScript examples"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-1">
            <Label htmlFor="model-picker" className="text-xs">
              Model Picker (Primary Provider)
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

        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {isLoadingChat ? (
            <p className="text-xs text-muted-foreground">Loading chat...</p>
          ) : messages.length === 0 && !isStreaming ? (
            <div className="flex h-full items-center justify-center text-center text-sm text-muted-foreground">
              Ask a question or paste code to start chatting.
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
                      <MarkdownRenderer content={message.content} />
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
            placeholder="Message the AI assistant..."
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
    </div>
  );
}
