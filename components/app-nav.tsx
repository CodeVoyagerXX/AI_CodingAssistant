import { AuthButton } from "@/components/auth-button";
import { EnvVarWarning } from "@/components/env-var-warning";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { hasEnvVars } from "@/lib/utils";
import Link from "next/link";
import { Suspense } from "react";

interface AppNavProps {
  activePath: "/protected" | "/documents" | "/chat" | "/editor";
}

const NAV_LINKS: Array<{ href: AppNavProps["activePath"]; label: string }> = [
  { href: "/protected", label: "Dashboard" },
  { href: "/documents", label: "Documents & RAG" },
  { href: "/chat", label: "AI Chat" },
  { href: "/editor", label: "Code Editor" },
];

export function AppNav({ activePath }: AppNavProps) {
  return (
    <nav className="w-full flex justify-center border-b border-b-foreground/10 h-16">
      <div className="w-full max-w-6xl flex justify-between items-center p-3 px-5 text-sm">
        <div className="flex gap-5 items-center font-semibold">
          <Link href="/">AI Coding Assistant</Link>
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={
                activePath === item.href
                  ? "text-foreground underline underline-offset-4"
                  : "text-muted-foreground font-normal hover:text-foreground"
              }
            >
              {item.label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <ThemeSwitcher />
          {!hasEnvVars ? (
            <EnvVarWarning />
          ) : (
            <Suspense>
              <AuthButton />
            </Suspense>
          )}
        </div>
      </div>
    </nav>
  );
}
