import { AIProvidersExhaustedError } from "@/lib/ai/fallback";
import { reportProviderOutageAlert } from "@/lib/alerts/alerts-service";
import { answerWithRag } from "@/lib/documents/rag";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import {
  checkDailyTokenLimit,
  estimateTokens,
  recordTokenUsage,
} from "@/lib/usage/token-limits";
import { NextResponse } from "next/server";

interface RagRequestBody {
  projectId?: string | number;
  question?: string;
  matchThreshold?: number;
  matchCount?: number;
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const body = (await request.json()) as RagRequestBody;
    const { projectId, question, matchThreshold, matchCount } = body;

    if (
      projectId === undefined ||
      projectId === null ||
      (typeof projectId === "string" && projectId.trim().length === 0)
    ) {
      return NextResponse.json(
        { error: "projectId is required" },
        { status: 400 },
      );
    }

    if (typeof question !== "string" || question.trim().length === 0) {
      return NextResponse.json(
        { error: "question is required" },
        { status: 400 },
      );
    }

    const limitCheck = await checkDailyTokenLimit({
      supabase: auth.supabase,
      userId: auth.user.id,
      source: "rag",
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

    const safeThreshold =
      typeof matchThreshold === "number" &&
      Number.isFinite(matchThreshold) &&
      matchThreshold >= 0 &&
      matchThreshold <= 1
        ? matchThreshold
        : undefined;

    const safeCount =
      typeof matchCount === "number" &&
      Number.isInteger(matchCount) &&
      matchCount >= 1 &&
      matchCount <= 20
        ? matchCount
        : undefined;

    try {
      const result = await answerWithRag({
        supabase: auth.supabase,
        projectId,
        question,
        matchThreshold: safeThreshold,
        matchCount: safeCount,
      });

      const contextTokens = result.retrievedChunks.reduce(
        (sum, c) => sum + estimateTokens(c.content),
        0,
      );
      await recordTokenUsage({
        supabase: auth.supabase,
        userId: auth.user.id,
        tokensToAdd:
          estimateTokens(question) +
          contextTokens +
          estimateTokens(result.answer),
        provider: result.providerUsed,
        failedProvider: result.failedProvider,
      });

      return NextResponse.json({
        answer: result.answer,
        citations: result.citations,
        providerUsed: result.providerUsed,
      });
    } catch (ragError: unknown) {
      if (ragError instanceof AIProvidersExhaustedError) {
        await recordTokenUsage({
          supabase: auth.supabase,
          userId: auth.user.id,
          tokensToAdd: 0,
          failedProvider: "gemini",
          countRequest: false,
        });
        await reportProviderOutageAlert({
          supabase: auth.supabase,
          userId: auth.user.id,
          source: "rag",
          error: ragError,
        });
        return NextResponse.json(
          {
            error:
              "Both AI providers are currently unavailable. An outage alert has been recorded.",
            code: "PROVIDERS_UNAVAILABLE",
          },
          { status: 503 },
        );
      }
      throw ragError;
    }
  } catch (error: unknown) {
    console.error("POST /api/rag error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to answer question";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
