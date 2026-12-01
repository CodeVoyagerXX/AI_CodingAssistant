"use client";

import { Button } from "@/components/ui/button";
import type { Citation } from "@/lib/documents/rag";
import { FileText, X } from "lucide-react";
import { useEffect, useState } from "react";

function citationLabel(c: Citation): string {
  return c.locationLabel && c.locationLabel !== "general"
    ? `${c.documentName} · ${c.locationLabel}`
    : c.documentName;
}

/**
 * Shows the retrieved excerpt behind a citation: document, page/section,
 * similarity and the exact chunk text the answer was grounded on.
 */
function SourceExcerptDialog({
  citation,
  onClose,
}: {
  citation: Citation;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Source: ${citationLabel(citation)}`}
        className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg border bg-background shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b p-4">
          <div className="min-w-0 space-y-1">
            <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
              <FileText className="h-4 w-4 shrink-0" />
              {citation.documentName}
            </p>
            <p className="text-xs text-muted-foreground">
              {citation.pageNumber !== null && `Page ${citation.pageNumber}`}
              {citation.pageNumber !== null && citation.sectionName && " · "}
              {citation.sectionName && `Section “${citation.sectionName}”`}
              {Number.isFinite(citation.similarity) &&
                ` · match ${(citation.similarity * 100).toFixed(0)}%`}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            aria-label="Close source"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="overflow-y-auto p-4">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Excerpt used for this answer
          </p>
          <pre className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 font-sans text-xs leading-relaxed">
            {citation.relevantText}
          </pre>
        </div>
      </div>
    </div>
  );
}

/**
 * Clickable source chips under an answer. Each chip opens the excerpt it
 * refers to. Duplicate document+location pairs are merged.
 */
export function SourcesList({ citations }: { citations?: Citation[] | null }) {
  const [open, setOpen] = useState<Citation | null>(null);

  if (!citations || citations.length === 0) return null;

  const uniqueDocs = Array.from(
    new Map(
      citations.map((c) => [`${c.documentName}::${c.locationLabel}`, c]),
    ).values(),
  );

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2 text-[11px] text-muted-foreground">
        <span className="font-medium">Sources:</span>
        {uniqueDocs.map((c, idx) => (
          <button
            key={`${c.documentName}-${c.locationLabel}-${idx}`}
            type="button"
            title="Show the excerpt this answer used"
            onClick={() => setOpen(c)}
            className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <FileText className="h-3 w-3" />
            {citationLabel(c)}
          </button>
        ))}
      </div>
      {open && (
        <SourceExcerptDialog citation={open} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
