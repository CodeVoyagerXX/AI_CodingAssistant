import { AuthButton } from "@/components/auth-button";
import { EnvVarWarning } from "@/components/env-var-warning";
import {
  WorkspaceShell,
  type WorkspacePath,
} from "@/components/workspace-shell";
import { isUserAdmin } from "@/lib/alerts/alerts-service";
import { createClient } from "@/lib/supabase/server";
import { hasEnvVars } from "@/lib/utils";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

async function AuthGate({
  requireAdmin = false,
  children,
}: {
  requireAdmin?: boolean;
  children: ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/auth/login");
  }

  if (requireAdmin) {
    const admin = await isUserAdmin(supabase, user.id);
    if (!admin) {
      redirect("/chat");
    }
  }

  return <>{children}</>;
}

export function AuthenticatedWorkspace({
  activePath,
  wide = false,
  requireAdmin = false,
  children,
}: {
  activePath: WorkspacePath;
  /** Wider content area, used by the chat page so chat and code fit side by side. */
  wide?: boolean;
  requireAdmin?: boolean;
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
    <WorkspaceShell activePath={activePath} authSlot={authSlot} wide={wide}>
      <Suspense
        fallback={
          <div className="text-sm text-muted-foreground">
            Loading workspace...
          </div>
        }
      >
        <AuthGate requireAdmin={requireAdmin}>{children}</AuthGate>
      </Suspense>
    </WorkspaceShell>
  );
}
