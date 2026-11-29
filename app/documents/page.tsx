import { AppNav } from "@/components/app-nav";
import { RagWorkspace } from "@/components/documents/rag-workspace";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";

async function AuthenticatedDocuments() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/auth/login");
  }

  return <RagWorkspace />;
}

export default function DocumentsPage() {
  return (
    <main className="min-h-screen flex flex-col items-center">
      <div className="flex-1 w-full flex flex-col items-center">
        <AppNav activePath="/documents" />
        <div className="flex-1 w-full max-w-6xl p-5">
          <Suspense
            fallback={
              <div className="text-sm text-muted-foreground">
                Loading documents workspace...
              </div>
            }
          >
            <AuthenticatedDocuments />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
