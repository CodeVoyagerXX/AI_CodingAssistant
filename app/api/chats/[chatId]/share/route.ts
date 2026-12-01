import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export interface ChatShareRecord {
  id: string;
  chat_id: number;
  created_at: string;
}

function parseChatId(rawId: string): number | null {
  const parsed = Number(rawId);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function shareUrl(request: Request, shareId: string): string {
  return `${new URL(request.url).origin}/share/${shareId}`;
}

function toShareError(action: string, error: { code?: string; message: string }) {
  if (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /could not find the table/i.test(error.message)
  ) {
    return new Error(
      `Chat sharing is not set up (${error.message}). Run supabase/chat_shares_schema.sql in your Supabase SQL Editor.`,
    );
  }
  return new Error(`Failed to ${action}: ${error.message}`);
}

async function findActiveShare(
  supabase: SupabaseClient,
  chatId: number,
): Promise<ChatShareRecord | null> {
  const { data, error } = await supabase
    .from("chat_shares")
    .select("id, chat_id, created_at")
    .eq("chat_id", chatId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw toShareError("read share link", error);
  return (data as ChatShareRecord | null) ?? null;
}

/** Current active share link for a chat the user owns, or `share: null`. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const chatId = parseChatId((await params).chatId);
    if (!chatId) {
      return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
    }

    const share = await findActiveShare(auth.supabase, chatId);
    return NextResponse.json({
      share,
      url: share ? shareUrl(request, share.id) : null,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to read share link";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Creates a read-only public link (or returns the existing active one). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const chatId = parseChatId((await params).chatId);
    if (!chatId) {
      return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
    }

    // RLS only returns the chat if the caller owns it.
    const { data: chat, error: chatError } = await auth.supabase
      .from("chats")
      .select("id")
      .eq("id", chatId)
      .maybeSingle();
    if (chatError) throw new Error(`Failed to read chat: ${chatError.message}`);
    if (!chat) {
      return NextResponse.json({ error: "Chat not found" }, { status: 404 });
    }

    const existing = await findActiveShare(auth.supabase, chatId);
    if (existing) {
      return NextResponse.json({
        share: existing,
        url: shareUrl(request, existing.id),
      });
    }

    const { data, error } = await auth.supabase
      .from("chat_shares")
      .insert({ chat_id: chatId, user_id: auth.user.id })
      .select("id, chat_id, created_at")
      .single();
    if (error || !data) {
      throw toShareError(
        "create share link",
        error ?? { message: "No row returned" },
      );
    }

    const share = data as ChatShareRecord;
    return NextResponse.json(
      { share, url: shareUrl(request, share.id) },
      { status: 201 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to create share link";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Revokes the active link; the public page stops working immediately. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const chatId = parseChatId((await params).chatId);
    if (!chatId) {
      return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
    }

    const { error } = await auth.supabase
      .from("chat_shares")
      .update({ revoked_at: new Date().toISOString() })
      .eq("chat_id", chatId)
      .is("revoked_at", null);
    if (error) throw toShareError("revoke share link", error);

    return NextResponse.json({ revoked: true });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to revoke share link";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
