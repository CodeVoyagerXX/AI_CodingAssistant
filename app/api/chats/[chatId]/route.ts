import {
  deleteChat,
  getChatWithMessages,
  updateChat,
} from "@/lib/chat/persistence";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

function parseChatId(rawId: string): number | null {
  const parsed = Number(rawId);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { chatId: rawChatId } = await params;
    const chatId = parseChatId(rawChatId);
    if (!chatId) {
      return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
    }

    const result = await getChatWithMessages(auth.supabase, chatId);
    if (!result) {
      return NextResponse.json({ error: "Chat not found" }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch chat";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { chatId: rawChatId } = await params;
    const chatId = parseChatId(rawChatId);
    if (!chatId) {
      return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
    }

    const body = (await request.json()) as {
      title?: unknown;
      customInstructions?: unknown;
    };

    const title = typeof body.title === "string" ? body.title : undefined;
    const customInstructions =
      body.customInstructions === null || typeof body.customInstructions === "string"
        ? body.customInstructions
        : undefined;

    if (title === undefined && customInstructions === undefined) {
      return NextResponse.json(
        { error: "Nothing to update" },
        { status: 400 },
      );
    }

    const chat = await updateChat(auth.supabase, chatId, {
      title,
      customInstructions,
    });
    return NextResponse.json({ chat });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to update chat";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { chatId: rawChatId } = await params;
    const chatId = parseChatId(rawChatId);
    if (!chatId) {
      return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
    }

    await deleteChat(auth.supabase, chatId);
    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to delete chat";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
