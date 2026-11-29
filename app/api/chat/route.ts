import { generateWithFallback } from "@/lib/ai/fallback";
import { resolveProviderOrder, type ProviderId } from "@/lib/ai/models";
import type { Message } from "@/lib/ai/provider";
import {
  autoTitleChat,
  deleteMessagesFrom,
  editMessageAndTrimFollowing,
  getChatWithMessages,
  saveMessage,
  updateChat,
  type ChatMessageRecord,
} from "@/lib/chat/persistence";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export type ChatActionMode = "send" | "regenerate" | "edit";

interface ChatRequestBody {
  chatId?: number;
  mode?: ChatActionMode;
  messages?: Message[];
  model?: string;
  providerPreference?: ProviderId;
  customInstructions?: string;
  editMessageId?: number;
  editedContent?: string;
  regenerateFromMessageId?: number;
}

function isValidMessage(value: unknown): value is Message {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { role?: unknown; content?: unknown };
  return (
    (candidate.role === "user" ||
      candidate.role === "assistant" ||
      candidate.role === "system") &&
    typeof candidate.content === "string"
  );
}

function toProviderMessages(records: ChatMessageRecord[]): Message[] {
  return records.map((m) => ({ role: m.role, content: m.content }));
}

function resolveActionMode(body: ChatRequestBody): ChatActionMode {
  if (
    body.mode === "regenerate" ||
    body.mode === "edit" ||
    body.mode === "send"
  ) {
    return body.mode;
  }
  if (
    typeof body.editMessageId === "number" &&
    Number.isInteger(body.editMessageId)
  ) {
    return "edit";
  }
  if (
    typeof body.regenerateFromMessageId === "number" &&
    Number.isInteger(body.regenerateFromMessageId)
  ) {
    return "regenerate";
  }
  return "send";
}

function buildMessagesWithCustomInstructions(
  messages: Message[],
  customInstructions?: string,
): Message[] {
  const trimmed = customInstructions?.trim();
  if (!trimmed) {
    return messages;
  }
  const withoutExistingSystem = messages.filter((m) => m.role !== "system");
  return [{ role: "system", content: trimmed }, ...withoutExistingSystem];
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedSupabase();
  if (!auth.ok) return auth.response;

  let body: ChatRequestBody;
  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const actionMode = resolveActionMode(body);
  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  let effectiveMessages = rawMessages.filter(isValidMessage);

  const chatId =
    typeof body.chatId === "number" &&
    Number.isInteger(body.chatId) &&
    body.chatId > 0
      ? body.chatId
      : undefined;

  if (chatId === undefined && effectiveMessages.length === 0) {
    return NextResponse.json(
      { error: "messages must be a non-empty array" },
      { status: 400 },
    );
  }

  let chatCustomInstructions: string | undefined;
  let firstUserMessage: string | undefined;

  if (chatId !== undefined) {
    try {
      const existing = await getChatWithMessages(auth.supabase, chatId);
      if (!existing) {
        return NextResponse.json({ error: "Chat not found" }, { status: 404 });
      }
      chatCustomInstructions = existing.chat.custom_instructions ?? undefined;

      if (
        typeof body.customInstructions === "string" &&
        body.customInstructions !== (existing.chat.custom_instructions ?? "")
      ) {
        await updateChat(auth.supabase, chatId, {
          customInstructions: body.customInstructions.trim() || null,
        });
        chatCustomInstructions = body.customInstructions.trim() || undefined;
      }

      if (actionMode === "regenerate") {
        const targetId =
          typeof body.regenerateFromMessageId === "number" &&
          Number.isInteger(body.regenerateFromMessageId)
            ? body.regenerateFromMessageId
            : [...existing.messages]
                .reverse()
                .find((m) => m.role === "assistant")?.id;

        if (targetId !== undefined) {
          await deleteMessagesFrom(auth.supabase, {
            chatId,
            fromMessageId: targetId,
          });
          const remaining = existing.messages.filter((m) => m.id < targetId);
          if (remaining.length > 0) {
            effectiveMessages = toProviderMessages(remaining);
          }
        } else if (
          existing.messages.length > 0 &&
          effectiveMessages.length === 0
        ) {
          effectiveMessages = toProviderMessages(existing.messages);
        }
      } else if (actionMode === "edit") {
        const targetUserMsg =
          typeof body.editMessageId === "number" &&
          Number.isInteger(body.editMessageId)
            ? existing.messages.find(
                (m) => m.id === body.editMessageId && m.role === "user",
              )
            : [...existing.messages]
                .reverse()
                .find((m) => m.role === "user");

        if (!targetUserMsg) {
          return NextResponse.json(
            { error: "User message to edit was not found" },
            { status: 404 },
          );
        }

        const updatedContent =
          typeof body.editedContent === "string"
            ? body.editedContent
            : [...effectiveMessages]
                .reverse()
                .find((m) => m.role === "user")?.content;

        if (!updatedContent || updatedContent.trim().length === 0) {
          return NextResponse.json(
            { error: "Edited message content cannot be empty" },
            { status: 400 },
          );
        }

        const updatedRecord = await editMessageAndTrimFollowing(auth.supabase, {
          chatId,
          messageId: targetUserMsg.id,
          content: updatedContent,
        });

        const historyUpToEdit = existing.messages
          .filter((m) => m.id <= targetUserMsg.id)
          .map((m) => (m.id === targetUserMsg.id ? updatedRecord : m));
        effectiveMessages = toProviderMessages(historyUpToEdit);
      } else {
        const latestMessage = effectiveMessages[effectiveMessages.length - 1];
        if (!latestMessage) {
          return NextResponse.json(
            { error: "messages must be a non-empty array" },
            { status: 400 },
          );
        }
        if (latestMessage.role === "user") {
          const savedUser = await saveMessage(auth.supabase, {
            chatId,
            role: "user",
            content: latestMessage.content,
          });
          if (existing.messages.length > 0) {
            effectiveMessages = toProviderMessages([
              ...existing.messages,
              savedUser,
            ]);
          }
        }
      }

      firstUserMessage = effectiveMessages.find(
        (m) => m.role === "user",
      )?.content;
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Failed to prepare chat";
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  if (effectiveMessages.length === 0) {
    return NextResponse.json(
      { error: "No messages available for generation" },
      { status: 400 },
    );
  }

  const providerPreference: ProviderId | undefined =
    body.providerPreference === "gemini" || body.providerPreference === "groq"
      ? body.providerPreference
      : undefined;

  const { primary, fallback, primaryModel, fallbackModel } =
    resolveProviderOrder({
      providerPreference,
      model: typeof body.model === "string" ? body.model : undefined,
    });

  const resolvedCustomInstructions =
    typeof body.customInstructions === "string"
      ? body.customInstructions
      : chatCustomInstructions;

  const messagesForAI = buildMessagesWithCustomInstructions(
    effectiveMessages,
    resolvedCustomInstructions,
  );

  const streamAbortController = new AbortController();
  const onRequestAbort = () => streamAbortController.abort();

  if (request.signal.aborted) {
    streamAbortController.abort();
    return new Response(null, { status: 499 });
  }
  request.signal.addEventListener("abort", onRequestAbort, { once: true });

  const responseStream = generateWithFallback(
    primary,
    fallback,
    messagesForAI,
    {
      signal: streamAbortController.signal,
      model: primaryModel,
      fallbackModel,
    },
  );

  const iterator = responseStream[Symbol.asyncIterator]();
  let firstStep: IteratorResult<string>;
  try {
    firstStep = await iterator.next();
  } catch (error: unknown) {
    request.signal.removeEventListener("abort", onRequestAbort);
    if (
      streamAbortController.signal.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      return new Response(null, { status: 499 });
    }
    const message =
      error instanceof Error ? error.message : "Failed to generate response";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let fullAssistantContent = "";
      let streamClosed = false;

      const closeStream = () => {
        if (!streamClosed) {
          streamClosed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed or errored by consumer cancel
          }
        }
      };

      try {
        let step = firstStep;
        while (!step.done) {
          if (streamAbortController.signal.aborted) {
            break;
          }
          const chunk = step.value;
          if (chunk) {
            fullAssistantContent += chunk;
            controller.enqueue(encoder.encode(chunk));
          }
          step = await iterator.next();
        }

        // Only persist assistant output and auto-title when generation completed cleanly.
        if (
          !streamAbortController.signal.aborted &&
          chatId !== undefined &&
          fullAssistantContent.length > 0
        ) {
          await saveMessage(auth.supabase, {
            chatId,
            role: "assistant",
            content: fullAssistantContent,
          });
          if (firstUserMessage) {
            await autoTitleChat(auth.supabase, {
              chatId,
              firstUserMessage,
            });
          }
        }

        closeStream();
      } catch (error: unknown) {
        if (
          !streamAbortController.signal.aborted &&
          !(error instanceof Error && error.name === "AbortError")
        ) {
          console.error("Chat stream failed mid-response:", error);
        }
        closeStream();
      } finally {
        request.signal.removeEventListener("abort", onRequestAbort);
      }
    },
    cancel() {
      streamAbortController.abort();
      request.signal.removeEventListener("abort", onRequestAbort);
      void iterator.return?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
