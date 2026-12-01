import type {
  AIProvider,
  GenerateResponseOptions,
  Message,
} from "./provider";

export interface GenerateWithFallbackOptions extends GenerateResponseOptions {
  /** Model override passed to the fallback provider (prevents leaking primary model IDs). */
  fallbackModel?: string;
  /** Optional hook invoked when switching from primary to fallback provider. */
  onFallback?: (event: {
    from: string;
    to: string;
    error: unknown;
  }) => void;
  /** Optional hook invoked when both primary and fallback providers fail. */
  onAllProvidersFailed?: (
    error: AIProvidersExhaustedError,
  ) => Promise<void> | void;
}

export class AIProvidersExhaustedError extends Error {
  readonly primaryProvider: string;
  readonly fallbackProvider: string;
  readonly primaryError: unknown;
  readonly fallbackError: unknown;

  constructor(params: {
    primaryProvider: string;
    fallbackProvider: string;
    primaryError: unknown;
    fallbackError: unknown;
  }) {
    const primaryMsg =
      params.primaryError instanceof Error
        ? params.primaryError.message
        : String(params.primaryError);
    const fallbackMsg =
      params.fallbackError instanceof Error
        ? params.fallbackError.message
        : String(params.fallbackError);
    super(
      `Both AI providers failed (${params.primaryProvider}: ${primaryMsg}; ${params.fallbackProvider}: ${fallbackMsg})`,
    );
    this.name = "AIProvidersExhaustedError";
    this.primaryProvider = params.primaryProvider;
    this.fallbackProvider = params.fallbackProvider;
    this.primaryError = params.primaryError;
    this.fallbackError = params.fallbackError;
  }
}

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    cause?: { status?: unknown };
  };
  if (typeof record.status === "number") return record.status;
  if (typeof record.statusCode === "number") return record.statusCode;
  if (typeof record.cause?.status === "number") return record.cause.status;
  return undefined;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

/**
 * Returns true for HTTP 429 rate limits, 5xx upstream errors, or network failures.
 */
export function shouldFallbackOnError(error: unknown): boolean {
  const status = getErrorStatus(error);
  const message = error instanceof Error ? error.message : String(error ?? "");

  const isRateLimit =
    status === 429 ||
    /\b429\b|resource_exhausted|rate[\s_-]?limit/i.test(message);
  const isProviderAuthFailure =
    status === 401 ||
    status === 403 ||
    /api[\s_-]?key|unauthorized|invalid.*key/i.test(message);
  const isProviderError =
    (typeof status === "number" && status >= 500) || status === undefined;

  return isRateLimit || isProviderAuthFailure || isProviderError;
}

/**
 * Streams responses from `primary`, automatically switching to `fallback` on
 * 429 rate-limit responses, 5xx errors, or network failures.
 */
export async function* generateWithFallback(
  primary: AIProvider,
  fallback: AIProvider,
  messages: Message[],
  options?: GenerateWithFallbackOptions,
): AsyncIterable<string> {
  try {
    yield* primary.generateResponseStream(messages, options);
  } catch (primaryError: unknown) {
    if (isAbortError(primaryError, options?.signal)) {
      throw primaryError;
    }

    if (!shouldFallbackOnError(primaryError)) {
      throw primaryError;
    }

    console.warn(
      `Primary provider (${primary.name}) failed. Falling back to ${fallback.name}.`,
    );
    options?.onFallback?.({
      from: primary.name,
      to: fallback.name,
      error: primaryError,
    });

    const fallbackOptions: GenerateResponseOptions = {
      ...options,
      model: options?.fallbackModel,
    };

    try {
      yield* fallback.generateResponseStream(messages, fallbackOptions);
    } catch (fallbackError: unknown) {
      if (isAbortError(fallbackError, options?.signal)) {
        throw fallbackError;
      }
      const exhaustedError = new AIProvidersExhaustedError({
        primaryProvider: primary.name,
        fallbackProvider: fallback.name,
        primaryError,
        fallbackError,
      });
      await options?.onAllProvidersFailed?.(exhaustedError);
      throw exhaustedError;
    }
  }
}
