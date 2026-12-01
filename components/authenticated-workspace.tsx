import { AuthButton } from "@/components/auth-button";
import { EnvVarWarning } from "@/components/env-var-warning";
import {
  WorkspaceShell,
  type WorkspacePath,
} from "@/components/workspace-shell";
import { createClient } from "@/lib/supabase/server";
import { hasEnvVars } from "@/lib/utils";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

async function AuthGate({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/auth/login");
  }

  return <>{children}</>;
}

export function AuthenticatedWorkspace({
  activePath,
  children,
}: {
  activePath: WorkspacePath;
  children: ReactNode;
}) {
  const authSlot = !hasEnvVars ? (
    <EnvVarWarning />
  ) : (
    <Suspense>
      <AuthButton />
    </Suspense>
  );

  return (
    <WorkspaceShell activePath={activePath} authSlot={authSlot}>
      <Suspense
        fallback={
          <div className="text-sm text-muted-foreground">
            Loading workspace...
          </div>
        }
      >
        <AuthGate>{children}</AuthGate>
      </Suspense>
    </WorkspaceShell>
  );
}
