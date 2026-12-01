import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { SourcesList } from "@/components/chat/sources-list";
import { Badge } from "@/components/ui/badge";
import type { Citation } from "@/lib/documents/rag";
import { createClient } from "@/lib/supabase/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: "Shared chat — DevAssist",
  robots: { index: false, follow: false },
};

interface SharedChat {
  title: string | null;
  created_at: string;
  shared_at: string;
  messages: Array<{
    role: "user" | "assistant";
    content: string;
    citations: Citation[] | null;
    created_at: string;
  }>;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Read-only public view of a shared chat. Works without login: data comes
 * from the get_shared_chat() RPC, which returns nothing once the link is
 * revoked.
 */
export default function SharedChatPage({
  params,
}: {
  params: Promise<{ shareId: string }>;
}) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link href="/" className="text-base font-bold tracking-tight">
            DevAssist
          </Link>
          <Badge variant="outline" className="text-[11px]">
            Read-only shared chat
          </Badge>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading chat...</p>
          }
        >
          <SharedChatContent params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function SharedChatContent({
  params,
}: {
  params: Promise<{ shareId: string }>;
}) {
  const { shareId } = await params;
  if (!UUID_RE.test(shareId)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_shared_chat", {
    p_share_id: shareId,
  });

  if (error) {
    console.error("get_shared_chat failed:", error.message);
  }
  const chat = (data as SharedChat | null) ?? null;
  if (!chat) notFound();

  return (
    <>
      <div className="space-y-1 border-b pb-3">
        <h1 className="text-lg font-semibold">{chat.title || "Chat"}</h1>
        <p className="text-xs text-muted-foreground">
          Shared {new Date(chat.shared_at).toLocaleString()} · the owner can
          revoke this link at any time
        </p>
      </div>

      {chat.messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This chat has no messages.
        </p>
      ) : (
        chat.messages.map((message, index) => {
          const isUser = message.role === "user";
          return (
            <div
              key={index}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-lg px-3.5 py-2.5 ${
                  isUser
                    ? "bg-primary text-primary-foreground"
                    : "border bg-card text-card-foreground"
                }`}
              >
                {isUser ? (
                  <p className="whitespace-pre-wrap text-sm">
                    {message.content}
                  </p>
                ) : (
                  <>
                    <MarkdownRenderer content={message.content} />
                    <SourcesList citations={message.citations} />
                  </>
                )}
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
