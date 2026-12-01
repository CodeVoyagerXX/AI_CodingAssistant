import { createAndDispatchAlert } from "@/lib/alerts/alerts-service";
import type { SupabaseClient } from "@supabase/supabase-js";

export const DEFAULT_DAILY_TOKEN_LIMIT = 50_000;

export interface DailyUsageSummary {
  tokensUsed: number;
  requestCount: number;
  dailyLimit: number;
  remaining: number;
  usageDate: string;
}

export interface TokenLimitCheckResult extends DailyUsageSummary {
  allowed: boolean;
}

export function getDailyTokenLimit(): number {
  const raw = process.env.DAILY_TOKEN_LIMIT;
  if (!raw) return DEFAULT_DAILY_TOKEN_LIMIT;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0
    ? parsed
    : DEFAULT_DAILY_TOKEN_LIMIT;
}

export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Approximates token count (~4 characters per token) for prompt/stream tracking.
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function isMissingUsageTableError(error: {
  code?: string;
  message?: string;
} | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /could not find the table/i.test(error.message ?? "")
  );
}

export async function getTodayUsage(params: {
  supabase: SupabaseClient;
  userId: string;
}): Promise<DailyUsageSummary> {
  const usageDate = getTodayUtcDate();
  const dailyLimit = getDailyTokenLimit();

  const { data, error } = await params.supabase
    .from("daily_usage")
    .select("tokens_used, request_count")
    .eq("user_id", params.userId)
    .eq("usage_date", usageDate)
    .maybeSingle();

  if (error) {
    if (isMissingUsageTableError(error)) {
      console.warn(
        "daily_usage table is missing; run supabase/usage_limits_schema.sql.",
      );
      return {
        tokensUsed: 0,
        requestCount: 0,
        dailyLimit,
        remaining: dailyLimit,
        usageDate,
      };
    }
    throw new Error(`Failed to check daily token usage: ${error.message}`);
  }

  const row = data as { tokens_used?: number; request_count?: number } | null;
  const tokensUsed = row?.tokens_used ?? 0;
  const requestCount = row?.request_count ?? 0;

  return {
    tokensUsed,
    requestCount,
    dailyLimit,
    remaining: Math.max(0, dailyLimit - tokensUsed),
    usageDate,
  };
}

/**
 * Checks whether the user's daily token usage has reached or exceeded `DAILY_TOKEN_LIMIT`.
 * When exceeded, writes a `type = 'limit'` alert (persisted first, then Slack).
 */
export async function checkDailyTokenLimit(params: {
  supabase: SupabaseClient;
  userId: string;
  source: string;
}): Promise<TokenLimitCheckResult> {
  const usage = await getTodayUsage(params);

  if (usage.tokensUsed < usage.dailyLimit) {
    return { ...usage, allowed: true };
  }

  try {
    const startOfDayIso = `${usage.usageDate}T00:00:00.000Z`;
    const { data: existingLimitAlert } = await params.supabase
      .from("alerts")
      .select("id")
      .eq("user_id", params.userId)
      .eq("type", "limit")
      .gte("created_at", startOfDayIso)
      .limit(1)
      .maybeSingle();

    if (!existingLimitAlert) {
      await createAndDispatchAlert({
        supabase: params.supabase,
        userId: params.userId,
        type: "limit",
        severity: "medium",
        summary: {
          title: "Daily token limit reached",
          message: `User reached daily token limit (${usage.tokensUsed}/${usage.dailyLimit} tokens).`,
          source: params.source,
          tokens_used: usage.tokensUsed,
          daily_limit: usage.dailyLimit,
          request_count: usage.requestCount,
          usage_date: usage.usageDate,
        },
      });
    }
  } catch (alertErr) {
    console.error("Failed to record limit alert:", alertErr);
  }

  return { ...usage, allowed: false };
}

function isMissingTelemetryColumnError(error: {
  code?: string;
  message?: string;
} | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST204" ||
    error.code === "42703" ||
    /column .* does not exist|could not find the .* column/i.test(
      error.message ?? "",
    )
  );
}

/**
 * Increments today's `tokens_used`, `request_count`, and optional provider usage/failure counts.
 */
export async function recordTokenUsage(params: {
  supabase: SupabaseClient;
  userId: string;
  tokensToAdd: number;
  provider?: "gemini" | "groq";
  failedProvider?: "gemini" | "groq";
  countRequest?: boolean;
}): Promise<void> {
  const usageDate = getTodayUtcDate();
  const safeTokens = Math.max(0, Math.round(params.tokensToAdd));
  const reqInc = params.countRequest === false ? 0 : 1;
  const geminiReqInc = params.provider === "gemini" && reqInc > 0 ? 1 : 0;
  const groqReqInc = params.provider === "groq" && reqInc > 0 ? 1 : 0;
  const geminiFailInc = params.failedProvider === "gemini" ? 1 : 0;
  const groqFailInc = params.failedProvider === "groq" ? 1 : 0;

  let includeTelemetry = true;
  let existingData: Record<string, number> | null = null;

  const fullSelect = await params.supabase
    .from("daily_usage")
    .select(
      "id, tokens_used, request_count, gemini_requests, groq_requests, gemini_failures, groq_failures",
    )
    .eq("user_id", params.userId)
    .eq("usage_date", usageDate)
    .maybeSingle();

  if (fullSelect.error) {
    if (isMissingUsageTableError(fullSelect.error)) {
      return;
    }
    if (isMissingTelemetryColumnError(fullSelect.error)) {
      includeTelemetry = false;
      const baseSelect = await params.supabase
        .from("daily_usage")
        .select("id, tokens_used, request_count")
        .eq("user_id", params.userId)
        .eq("usage_date", usageDate)
        .maybeSingle();
      if (baseSelect.error) {
        console.warn("Failed to read daily_usage before update:", baseSelect.error);
        return;
      }
      existingData = baseSelect.data as Record<string, number> | null;
    } else {
      console.warn("Failed to read daily_usage before update:", fullSelect.error);
      return;
    }
  } else {
    existingData = fullSelect.data as Record<string, number> | null;
  }

  if (existingData) {
    const updatePayload: Record<string, unknown> = {
      tokens_used: (existingData.tokens_used ?? 0) + safeTokens,
      request_count: (existingData.request_count ?? 0) + reqInc,
      updated_at: new Date().toISOString(),
    };
    if (includeTelemetry) {
      updatePayload.gemini_requests =
        (existingData.gemini_requests ?? 0) + geminiReqInc;
      updatePayload.groq_requests =
        (existingData.groq_requests ?? 0) + groqReqInc;
      updatePayload.gemini_failures =
        (existingData.gemini_failures ?? 0) + geminiFailInc;
      updatePayload.groq_failures =
        (existingData.groq_failures ?? 0) + groqFailInc;
    }

    const { error: updateError } = await params.supabase
      .from("daily_usage")
      .update(updatePayload)
      .eq("id", existingData.id);

    if (updateError) {
      console.warn("Failed to update daily_usage:", updateError);
    }
    return;
  }

  const insertPayload: Record<string, unknown> = {
    user_id: params.userId,
    usage_date: usageDate,
    tokens_used: safeTokens,
    request_count: reqInc,
  };
  if (includeTelemetry) {
    insertPayload.gemini_requests = geminiReqInc;
    insertPayload.groq_requests = groqReqInc;
    insertPayload.gemini_failures = geminiFailInc;
    insertPayload.groq_failures = groqFailInc;
  }

  const { error: insertError } = await params.supabase
    .from("daily_usage")
    .insert(insertPayload);

  if (insertError) {
    console.warn("Failed to insert daily_usage:", insertError);
  }
}
