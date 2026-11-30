import { AppNav } from "@/components/app-nav";
import { CodeEditorWorkspace } from "@/components/editor/code-editor-workspace";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";

async function AuthenticatedEditor() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/auth/login");
  }

  return <CodeEditorWorkspace />;
}

export default function EditorPage() {
  return (
    <main className="min-h-screen flex flex-col items-center">
      <div className="flex-1 w-full flex flex-col items-center">
        <AppNav activePath="/editor" />
        <div className="flex-1 w-full max-w-6xl p-5">
          <Suspense
            fallback={
              <div className="text-sm text-muted-foreground">
                Loading code editor...
              </div>
            }
          >
            <AuthenticatedEditor />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
