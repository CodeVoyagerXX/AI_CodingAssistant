"use client";

import { Button } from "@/components/ui/button";
import { Check, Code2, Copy } from "lucide-react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import remarkGfm from "remark-gfm";

export type OpenCodeHandler = (code: string, language: string) => void;

function CodeBlock({
  language,
  code,
  onOpenCode,
}: {
  language: string;
  code: string;
  onOpenCode?: OpenCodeHandler;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-md border bg-zinc-950 text-xs">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900 px-3 py-1 text-zinc-300">
        <span className="font-mono">{language || "code"}</span>
        <div className="flex items-center gap-1">
          {onOpenCode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white"
              onClick={() => onOpenCode(code, language)}
            >
              <Code2 className="h-3 w-3" />
              Open in editor
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white"
            onClick={handleCopy}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy
              </>
            )}
          </Button>
        </div>
      </div>
      <SyntaxHighlighter
        language={language || "text"}
        style={oneDark}
        customStyle={{
          margin: 0,
          borderRadius: 0,
          padding: "0.75rem",
          fontSize: "0.75rem",
          lineHeight: "1.5",
        }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

/**
 * Renders chat messages with GitHub-flavored Markdown and syntax-highlighted code blocks.
 */
export function MarkdownRenderer({
  content,
  onOpenCode,
}: {
  content: string;
  onOpenCode?: OpenCodeHandler;
}) {
  return (
    <div className="space-y-2 text-sm leading-relaxed break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const match = /language-([\w-]+)/.exec(className ?? "");
            const rawCode = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || rawCode.includes("\n");

            if (isBlock) {
              return (
                <CodeBlock
                  language={match?.[1] ?? "text"}
                  code={rawCode}
                  onOpenCode={onOpenCode}
                />
              );
            }

            return (
              <code
                className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
                {...props}
              >
                {children}
              </code>
            );
          },
          ul({ children }) {
            return <ul className="list-disc space-y-1 pl-5">{children}</ul>;
          },
          ol({ children }) {
            return <ol className="list-decimal space-y-1 pl-5">{children}</ol>;
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4 hover:text-primary"
              >
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border text-xs">
                  {children}
                </table>
              </div>
            );
          },
          th({ children }) {
            return (
              <th className="border bg-muted px-2 py-1 text-left font-semibold">
                {children}
              </th>
            );
          },
          td({ children }) {
            return <td className="border px-2 py-1">{children}</td>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
