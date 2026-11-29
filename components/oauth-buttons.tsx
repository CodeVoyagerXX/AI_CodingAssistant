"use client";

import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { useState, type ReactNode } from "react";

export type OAuthProvider = "github" | "google";

interface ProviderConfig {
  label: string;
  loadingLabel: string;
  icon: ReactNode;
}

const OAUTH_PROVIDERS: Record<OAuthProvider, ProviderConfig> = {
  github: {
    label: "Continue with GitHub",
    loadingLabel: "Redirecting to GitHub...",
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-4 w-4 fill-current"
      >
        <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
      </svg>
    ),
  },
  google: {
    label: "Continue with Google",
    loadingLabel: "Redirecting to Google...",
    icon: (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.22 7.21 24 12 24Z"
        />
        <path
          fill="#FBBC05"
          d="M5.02 14.03c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.21H1.01A11.97 11.97 0 0 0 0 11.69c0 1.94.46 3.77 1.01 5.48l4.01-3.14Z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.79 0 3.4.62 4.67 1.82l3.5-3.5C18.07 1.14 15.3 0 12 0 7.21 0 3.05 2.78 1.01 6.21l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
        />
      </svg>
    ),
  },
};

const DEFAULT_PROVIDERS: OAuthProvider[] = ["github", "google"];

interface OAuthButtonsProps {
  disabled?: boolean;
  nextPath?: string;
  providers?: OAuthProvider[];
  showDivider?: boolean;
  onError?: (message: string | null) => void;
}

/**
 * Renders Supabase OAuth sign-in buttons and redirects back through /auth/callback.
 */
export function OAuthButtons({
  disabled = false,
  nextPath = "/protected",
  providers = DEFAULT_PROVIDERS,
  showDivider = false,
  onError,
}: OAuthButtonsProps) {
  const [loadingProvider, setLoadingProvider] = useState<OAuthProvider | null>(
    null,
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const handleOAuthSignIn = async (provider: OAuthProvider) => {
    const supabase = createClient();
    setLoadingProvider(provider);
    setLocalError(null);
    onError?.(null);

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      if (error) throw error;
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : `Failed to sign in with ${provider}`;
      if (onError) {
        onError(message);
      } else {
        setLocalError(message);
      }
      setLoadingProvider(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {showDivider && (
        <div className="relative my-1 text-center text-xs uppercase text-muted-foreground after:absolute after:inset-0 after:top-1/2 after:z-0 after:flex after:items-center after:border-t after:border-border">
          <span className="relative z-10 bg-card px-2">Or continue with</span>
        </div>
      )}
      {providers.map((provider) => {
        const config = OAUTH_PROVIDERS[provider];
        const isCurrentLoading = loadingProvider === provider;
        return (
          <Button
            key={provider}
            type="button"
            variant="outline"
            className="w-full"
            disabled={disabled || loadingProvider !== null}
            onClick={() => handleOAuthSignIn(provider)}
          >
            {config.icon}
            {isCurrentLoading ? config.loadingLabel : config.label}
          </Button>
        );
      })}
      {localError && <p className="text-sm text-red-500">{localError}</p>}
    </div>
  );
}
