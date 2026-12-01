import { AIProvidersExhaustedError } from "@/lib/ai/fallback";
import { reportProviderOutageAlert } from "@/lib/alerts/alerts-service";
import {
  chunksToCitations,
  formatRetrievedContext,
  retrieveDocumentChunks,
  type Citation,
} from "@/lib/documents/rag";
import { MAX_EDITOR_LINES } from "@/lib/editor/edits";
import {
  InvalidAIEditsError,
  generateStructuredEdits,
  type LineSelection,
} from "@/lib/editor/structured-edits";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import {
  checkDailyTokenLimit,
  estimateTokens,
  recordTokenUsage,
} from "@/lib/usage/token-limits";
import { NextResponse } from "next/server";

interface SuggestEditsBody {
  code?: unknown;
  prompt?: unknown;
  language?: unknown;
  projectId?: unknown;
  useProjectDocs?: unknown;
  selection?: unknown;
}

function parseSelection(raw: unknown, lineCount: number): LineSelection | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { startLine, endLine } = raw as {
    startLine?: unknown;
    endLine?: unknown;
  };
  if (
    typeof startLine !== "number" ||
    typeof endLine !== "number" ||
    !Number.isInteger(startLine) ||
    !Number.isInteger(endLine) ||
    startLine < 1 ||
    endLine < startLine ||
    endLine > lineCount
  ) {
    return null;
  }
  return { startLine, endLine };
}

export async function POST(request: Request) {
  let userIdForAlert: string | null = null;

  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;
    userIdForAlert = auth.user.id;

    const body = (await request.json()) as SuggestEditsBody;
    const code = typeof body.code === "string" ? body.code : "";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const language =
      typeof body.language === "string" ? body.language : undefined;
    const projectId =
      typeof body.projectId === "number" &&
      Number.isInteger(body.projectId) &&
      body.projectId > 0
        ? body.projectId
        : undefined;
    const useProjectDocs = body.useProjectDocs !== false;

    if (!code.trim()) {
      return NextResponse.json({ error: "code is required" }, { status: 400 });
    }

    if (!prompt) {
      return NextResponse.json(
        { error: "prompt is required" },
        { status: 400 },
      );
    }

    const lineCount = code.split(/\r?\n/).length;
    if (lineCount > MAX_EDITOR_LINES) {
      return NextResponse.json(
        {
          error: `File exceeds the ${MAX_EDITOR_LINES}-line limit (${lineCount} lines). Please select a smaller portion.`,
        },
        { status: 400 },
      );
    }

    const selection =
      body.selection === undefined || body.selection === null
        ? undefined
        : parseSelection(body.selection, lineCount);
    if (selection === null) {
      return NextResponse.json(
        { error: "selection must be 1-based line numbers inside the code" },
        { status: 400 },
      );
    }

    const limitCheck = await checkDailyTokenLimit({
      supabase: auth.supabase,
      userId: auth.user.id,
      source: "code_editor",
    });
    if (!limitCheck.allowed) {
      return NextResponse.json(
        {
          error: `Daily token limit reached (${limitCheck.tokensUsed}/${limitCheck.dailyLimit} tokens). Please try again tomorrow.`,
          code: "DAILY_LIMIT_REACHED",
          usage: limitCheck,
        },
        { status: 429 },
      );
    }

    let documentationContext: string | undefined;
    let sources: Citation[] = [];

    if (projectId !== undefined && useProjectDocs) {
      try {
        const ragQuery = `${prompt}\n${code.slice(0, 1200)}`;
        const chunks = await retrieveDocumentChunks({
          supabase: auth.supabase,
          projectId,
          query: ragQuery,
          matchThreshold: 0.45,
          matchCount: 4,
        });
        if (chunks.length > 0) {
          documentationContext = formatRetrievedContext(chunks);
          sources = chunksToCitations(chunks);
        }
      } catch (ragErr) {
        console.warn("Code assistant RAG lookup skipped:", ragErr);
      }
    }

    const result = await generateStructuredEdits({
      code,
      prompt,
      language,
      documentationContext,
      selection,
    });

    const tokensUsed =
      estimateTokens(code + prompt + (documentationContext ?? "")) +
      estimateTokens(result.explanation + JSON.stringify(result.edits));
    await recordTokenUsage({
      supabase: auth.supabase,
      userId: auth.user.id,
      tokensToAdd: tokensUsed,
      provider: result.providerUsed,
      failedProvider: result.providerUsed === "groq" ? "gemini" : undefined,
    });

    return NextResponse.json({
      ...result,
      sources,
    });
  } catch (error: unknown) {
    if (error instanceof InvalidAIEditsError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: 422 },
      );
    }
    if (error instanceof AIProvidersExhaustedError) {
      const auth = await getAuthenticatedSupabase();
      if (auth.ok) {
        await reportProviderOutageAlert({
          supabase: auth.supabase,
          userId: userIdForAlert,
          source: "code_editor",
          error,
        });
      }
      return NextResponse.json(
        {
          error:
            "Both AI providers are currently unavailable. An outage alert has been recorded.",
          code: "PROVIDERS_UNAVAILABLE",
        },
        { status: 503 },
      );
    }
    console.error("POST /api/editor/suggest error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate code edits";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
