import type { Message } from "@/lib/ai/provider";
import type { Citation } from "@/lib/documents/rag";
import type { SupabaseClient } from "@supabase/supabase-js";

export const DEFAULT_CHAT_TITLE = "New Chat";
export const AUTO_TITLE_MAX_LENGTH = 50;

export interface ChatRecord {
  id: number;
  user_id: string;
  title: string;
  custom_instructions: string | null;
  created_at: string;
}

export interface ChatMessageRecord {
  id: number;
  chat_id: number;
  role: Message["role"];
  content: string;
  citations?: Citation[] | null;
  created_at: string;
}

/**
 * Generates a simple ~50-char chat title from the user's first message
 * without calling an LLM.
 */
export function buildAutoTitle(
  firstUserMessage: string,
  maxLength = AUTO_TITLE_MAX_LENGTH,
): string {
  const normalized = firstUserMessage.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return DEFAULT_CHAT_TITLE;
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  const clipped = normalized.slice(0, maxLength).trimEnd();
  return `${clipped}...`;
}

function toPersistenceError(action: string, error: { code?: string; message: string } | null): Error {
  if (
    error?.code === "PGRST205" ||
    error?.code === "42P01" ||
    /could not find the table/i.test(error?.message ?? "")
  ) {
    return new Error(
      `Supabase chat tables are missing (${error?.message}). Run supabase/chat_schema.sql in your Supabase SQL Editor.`,
    );
  }
  return new Error(`Failed to ${action}: ${error?.message ?? "Unknown error"}`);
}

export async function listChats(
  supabase: SupabaseClient,
): Promise<ChatRecord[]> {
  const { data, error } = await supabase
    .from("chats")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    throw toPersistenceError("list chats", error);
  }
  return (data ?? []) as ChatRecord[];
}

export async function createChat(
  supabase: SupabaseClient,
  params: {
    userId: string;
    title?: string;
    customInstructions?: string | null;
  },
): Promise<ChatRecord> {
  const { data, error } = await supabase
    .from("chats")
    .insert({
      user_id: params.userId,
      title: params.title?.trim() || DEFAULT_CHAT_TITLE,
      custom_instructions: params.customInstructions ?? null,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw toPersistenceError("create chat", error);
  }
  return data as ChatRecord;
}

export async function getChatWithMessages(
  supabase: SupabaseClient,
  chatId: number,
): Promise<{ chat: ChatRecord; messages: ChatMessageRecord[] } | null> {
  const { data: chat, error: chatError } = await supabase
    .from("chats")
    .select("*")
    .eq("id", chatId)
    .maybeSingle();

  if (chatError) {
    throw new Error(`Failed to fetch chat: ${chatError.message}`);
  }
  if (!chat) {
    return null;
  }

  const { data: messages, error: messagesError } = await supabase
    .from("messages")
    .select("*")
    .eq("chat_id", chatId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (messagesError) {
    throw new Error(`Failed to fetch messages: ${messagesError.message}`);
  }

  return {
    chat: chat as ChatRecord,
    messages: (messages ?? []) as ChatMessageRecord[],
  };
}

export async function updateChat(
  supabase: SupabaseClient,
  chatId: number,
  updates: {
    title?: string;
    customInstructions?: string | null;
  },
): Promise<ChatRecord> {
  const payload: { title?: string; custom_instructions?: string | null } = {};
  if (updates.title !== undefined) {
    payload.title = updates.title.trim() || DEFAULT_CHAT_TITLE;
  }
  if (updates.customInstructions !== undefined) {
    payload.custom_instructions = updates.customInstructions;
  }

  const { data, error } = await supabase
    .from("chats")
    .update(payload)
    .eq("id", chatId)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(`Failed to update chat: ${error?.message ?? "Chat not found"}`);
  }
  return data as ChatRecord;
}

export async function deleteChat(
  supabase: SupabaseClient,
  chatId: number,
): Promise<void> {
  const { error } = await supabase.from("chats").delete().eq("id", chatId);
  if (error) {
    throw new Error(`Failed to delete chat: ${error.message}`);
  }
}

export async function saveMessage(
  supabase: SupabaseClient,
  params: {
    chatId: number;
    role: Message["role"];
    content: string;
    citations?: Citation[];
  },
): Promise<ChatMessageRecord> {
  const payload: Record<string, unknown> = {
    chat_id: params.chatId,
    role: params.role,
    content: params.content,
  };
  if (params.citations && params.citations.length > 0) {
    payload.citations = params.citations;
  }

  let { data, error } = await supabase
    .from("messages")
    .insert(payload)
    .select("*")
    .single();

  if (
    error &&
    payload.citations !== undefined &&
    (error.code === "PGRST204" ||
      error.code === "42703" ||
      /citations/i.test(error.message ?? ""))
  ) {
    // Fallback if database has not added messages.citations column yet.
    const retry = await supabase
      .from("messages")
      .insert({
        chat_id: params.chatId,
        role: params.role,
        content: params.content,
      })
      .select("*")
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error || !data) {
    throw new Error(
      `Failed to save message: ${error?.message ?? "No row returned"}`,
    );
  }
  return data as ChatMessageRecord;
}

/**
 * Updates `chats.title` after the first assistant response completes if the
 * chat still has the default title ('New Chat').
 */
export async function autoTitleChat(
  supabase: SupabaseClient,
  params: {
    chatId: number;
    firstUserMessage: string;
  },
): Promise<string | null> {
  const title = buildAutoTitle(params.firstUserMessage);
  if (title === DEFAULT_CHAT_TITLE) {
    return null;
  }

  const { data, error } = await supabase
    .from("chats")
    .update({ title })
    .eq("id", params.chatId)
    .eq("title", DEFAULT_CHAT_TITLE)
    .select("title")
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to auto-title chat: ${error.message}`);
  }

  return (data as { title: string } | null)?.title ?? null;
}

/**
 * Updates a message's content and deletes any subsequent messages in the chat
 * so an edited prompt can be regenerated cleanly.
 */
export async function editMessageAndTrimFollowing(
  supabase: SupabaseClient,
  params: {
    chatId: number;
    messageId: number;
    content: string;
  },
): Promise<ChatMessageRecord> {
  const { data, error: updateError } = await supabase
    .from("messages")
    .update({ content: params.content })
    .eq("id", params.messageId)
    .eq("chat_id", params.chatId)
    .eq("role", "user")
    .select("*")
    .single();

  if (updateError || !data) {
    throw new Error(
      `Failed to update message: ${updateError?.message ?? "Message not found"}`,
    );
  }

  const { error: deleteError } = await supabase
    .from("messages")
    .delete()
    .eq("chat_id", params.chatId)
    .gt("id", params.messageId);

  if (deleteError) {
    throw new Error(
      `Failed to clear following messages: ${deleteError.message}`,
    );
  }

  return data as ChatMessageRecord;
}

/**
 * Removes messages from `fromMessageId` onward (inclusive) before regenerating
 * an assistant response.
 */
export async function deleteMessagesFrom(
  supabase: SupabaseClient,
  params: {
    chatId: number;
    fromMessageId: number;
  },
): Promise<void> {
  const { error } = await supabase
    .from("messages")
    .delete()
    .eq("chat_id", params.chatId)
    .gte("id", params.fromMessageId);

  if (error) {
    throw new Error(`Failed to delete messages: ${error.message}`);
  }
}

/**
 * Deletes the last assistant message (and any messages after it) in a chat.
 */
export async function deleteLastAssistantMessage(
  supabase: SupabaseClient,
  chatId: number,
): Promise<number | null> {
  const { data, error } = await supabase
    .from("messages")
    .select("id")
    .eq("chat_id", chatId)
    .eq("role", "assistant")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to locate assistant message: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  const targetId = (data as { id: number }).id;
  await deleteMessagesFrom(supabase, { chatId, fromMessageId: targetId });
  return targetId;
}
