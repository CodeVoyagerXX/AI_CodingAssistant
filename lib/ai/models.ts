import { DEFAULT_GEMINI_MODEL, GeminiProvider } from "./gemini";
import { DEFAULT_GROQ_MODEL, GroqProvider } from "./groq";
import type { AIProvider } from "./provider";

export type ProviderId = "gemini" | "groq";

export interface ModelOption {
  id: string;
  label: string;
  provider: ProviderId;
}

export const AVAILABLE_MODELS: ModelOption[] = [
  {
    id: DEFAULT_GEMINI_MODEL,
    label: "Gemini 3.5 Flash-Lite",
    provider: "gemini",
  },
  {
    id: DEFAULT_GROQ_MODEL,
    label: "GPT-OSS 120B (Groq)",
    provider: "groq",
  },
];

export interface ResolveProviderInput {
  providerPreference?: ProviderId;
  model?: string;
}

/**
 * Instantiates primary and fallback providers based on `providerPreference`
 * (or the selected `model` when `providerPreference` is omitted).
 */
export function resolveProviderOrder(
  input?: string | ResolveProviderInput,
): {
  primary: AIProvider;
  fallback: AIProvider;
  primaryProvider: ProviderId;
  primaryModel: string;
  fallbackModel: string;
} {
  const requestedModel = typeof input === "string" ? input : input?.model;
  const requestedProvider =
    typeof input === "string" ? undefined : input?.providerPreference;

  const matchedModel = AVAILABLE_MODELS.find((m) => m.id === requestedModel);
  const primaryProvider: ProviderId =
    requestedProvider === "groq" || requestedProvider === "gemini"
      ? requestedProvider
      : (matchedModel?.provider ?? "gemini");

  const gemini = new GeminiProvider();
  const groq = new GroqProvider();

  if (primaryProvider === "groq") {
    return {
      primary: groq,
      fallback: gemini,
      primaryProvider: "groq",
      primaryModel:
        matchedModel?.provider === "groq" ? matchedModel.id : DEFAULT_GROQ_MODEL,
      fallbackModel: DEFAULT_GEMINI_MODEL,
    };
  }

  return {
    primary: gemini,
    fallback: groq,
    primaryProvider: "gemini",
    primaryModel:
      matchedModel?.provider === "gemini"
        ? matchedModel.id
        : DEFAULT_GEMINI_MODEL,
    fallbackModel: DEFAULT_GROQ_MODEL,
  };
}
