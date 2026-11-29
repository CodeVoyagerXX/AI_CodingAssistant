import { AppNav } from "@/components/app-nav";
import { ChatWorkspace } from "@/components/chat/chat-workspace";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";

async function AuthenticatedChat() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/auth/login");
  }

  return <ChatWorkspace />;
}

export default function ChatPage() {
  return (
    <main className="min-h-screen flex flex-col items-center">
      <div className="flex-1 w-full flex flex-col items-center">
        <AppNav activePath="/chat" />
        <div className="flex-1 w-full max-w-6xl p-5">
          <Suspense
            fallback={
              <div className="text-sm text-muted-foreground">
                Loading workspace...
              </div>
            }
          >
            <AuthenticatedChat />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
