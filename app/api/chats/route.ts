import { createChat, listChats } from "@/lib/chat/persistence";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const chats = await listChats(auth.supabase);
    return NextResponse.json({ chats });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to list chats";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    let body: { title?: unknown; customInstructions?: unknown } = {};
    try {
      body = (await request.json()) as {
        title?: unknown;
        customInstructions?: unknown;
      };
    } catch {
      // Allow empty POST body to create a default New Chat
    }

    const title = typeof body.title === "string" ? body.title : undefined;
    const customInstructions =
      typeof body.customInstructions === "string"
        ? body.customInstructions
        : null;

    const chat = await createChat(auth.supabase, {
      userId: auth.user.id,
      title,
      customInstructions,
    });

    return NextResponse.json({ chat }, { status: 201 });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to create chat";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
