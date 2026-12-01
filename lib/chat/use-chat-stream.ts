"use client";

import type { ProviderId } from "@/lib/ai/models";
import type { Message } from "@/lib/ai/provider";
import type { Citation } from "@/lib/documents/rag";
import { useCallback, useRef, useState } from "react";

export interface UIMessage extends Message {
  id?: number;
  citations?: Citation[];
}

export interface StreamChatRequest {
  chatId?: number;
  projectId?: number;
  useProjectDocs?: boolean;
  strictDocsOnly?: boolean;
  mode?: "send" | "regenerate" | "edit";
  messages?: Message[];
  model?: string;
  providerPreference?: ProviderId;
  customInstructions?: string;
  editMessageId?: number;
  editedContent?: string;
  regenerateFromMessageId?: number;
  onChunk?: (chunk: string, accumulated: string) => void;
}

export interface StreamChatResult {
  content: string;
  aborted: boolean;
  citations: Citation[];
}

function decodeCitationsHeader(headerValue: string | null): Citation[] {
  if (!headerValue) return [];
  try {
    const binary = atob(headerValue);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? (parsed as Citation[]) : [];
  } catch {
    return [];
  }
}

/**
 * Prepends custom system instructions without duplicating system messages.
 */
export function prependSystemInstruction(
  messages: Message[],
  customInstructions?: string,
): Message[] {
  const trimmed = customInstructions?.trim();
  if (!trimmed) return messages;
  return [
    { role: "system", content: trimmed },
    ...messages.filter((m) => m.role !== "system"),
  ];
}

/**
 * Removes the trailing assistant message (and anything after it) from local state
 * so Regenerate can re-stream a fresh reply with the same prompt history.
 */
export function prepareRegenerateHistory<T extends UIMessage>(messages: T[]): {
  messages: T[];
  regenerateFromMessageId?: number;
} {
  let lastAssistantIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") {
      lastAssistantIdx = i;
      break;
    }
  }

  if (lastAssistantIdx === -1) {
    return { messages };
  }

  return {
    messages: messages.slice(0, lastAssistantIdx),
    regenerateFromMessageId: messages[lastAssistantIdx].id,
  };
}

/**
 * Updates the last user message in local state and removes all subsequent messages
 * (such as the assistant reply) before re-running generation.
 */
export function prepareEditLastUserHistory<T extends UIMessage>(
  messages: T[],
  editedContent: string,
): {
  messages: T[];
  editMessageId?: number;
  editedContent: string;
} {
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  if (lastUserIdx === -1) {
    return { messages, editedContent };
  }

  const target = messages[lastUserIdx];
  const trimmed = messages.slice(0, lastUserIdx + 1);
  trimmed[lastUserIdx] = { ...target, content: editedContent };

  return {
    messages: trimmed,
    editMessageId: target.id,
    editedContent,
  };
}

/**
 * Client hook for streaming `/api/chat` responses with AbortController stop support.
 */
export function useChatStream() {
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [streamingCitations, setStreamingCitations] = useState<Citation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  }, []);

  const startStream = useCallback(
    async ({
      onChunk,
      ...payload
    }: StreamChatRequest): Promise<StreamChatResult> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsStreaming(true);
      setStreamingContent("");
      setStreamingCitations([]);
      setError(null);

      let accumulated = "";
      let citations: Citation[] = [];
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!response.ok) {
          let message = `Request failed with status ${response.status}`;
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson.error) message = errJson.error;
          } catch {
            // Keep default HTTP status message
          }
          throw new Error(message);
        }

        citations = decodeCitationsHeader(
          response.headers.get("X-Rag-Citations"),
        );
        setStreamingCitations(citations);

        if (!response.body) {
          throw new Error("Response stream body is empty");
        }

        reader = response.body.getReader();
        const decoder = new TextDecoder();

        while (true) {
          if (controller.signal.aborted) {
            await reader.cancel();
            return { content: accumulated, aborted: true, citations };
          }

          const { done, value } = await reader.read();
          if (done) break;

          const text = decoder.decode(value, { stream: true });
          if (text) {
            accumulated += text;
            setStreamingContent(accumulated);
            onChunk?.(text, accumulated);
          }
        }

        const tail = decoder.decode();
        if (tail) {
          accumulated += tail;
          setStreamingContent(accumulated);
          onChunk?.(tail, accumulated);
        }

        return { content: accumulated, aborted: false, citations };
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return { content: accumulated, aborted: true, citations };
        }
        const message =
          err instanceof Error ? err.message : "Streaming request failed";
        setError(message);
        throw err;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setIsStreaming(false);
        }
      }
    },
    [],
  );

  return {
    isStreaming,
    streamingContent,
    streamingCitations,
    error,
    startStream,
    stop,
  };
}
