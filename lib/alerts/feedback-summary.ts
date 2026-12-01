import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import {
  AIProvidersExhaustedError,
  shouldFallbackOnError,
} from "../ai/fallback";
import { DEFAULT_GEMINI_MODEL } from "../ai/gemini";
import { getGeminiClient } from "../ai/gemini-client";
import { DEFAULT_GROQ_MODEL } from "../ai/groq";
import { getGroqClient } from "../ai/groq-client";

export const FeedbackSummaryZodSchema = z.object({
  severity: z.enum(["high", "medium", "low"]),
  issue_description: z.string().trim().min(1),
  question: z.string().trim().min(1),
  answer: z.string().trim().min(1),
});

export type FeedbackSummary = z.infer<typeof FeedbackSummaryZodSchema>;

export const FEEDBACK_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    severity: {
      type: Type.STRING,
      enum: ["high", "medium", "low"],
      description:
        "Severity of the reported AI answer issue: high (dangerous/hallucinated/critical bug), medium (incomplete/misleading), low (minor/stylistic).",
    },
    issue_description: {
      type: Type.STRING,
      description: "Concise one-sentence summary of what may be wrong.",
    },
    question: {
      type: Type.STRING,
      description: "The user question that was asked.",
    },
    answer: {
      type: Type.STRING,
      description: "The AI answer being reported (concise summary or excerpt).",
    },
  },
  required: ["severity", "issue_description", "question", "answer"],
};

function buildFeedbackPrompt(params: {
  question: string;
  answer: string;
  reason?: string;
}): string {
  const reasonLine = params.reason?.trim()
    ? `Reporter note: ${params.reason.trim()}\n`
    : "";

  return `You are triaging a user report on an AI assistant answer.
Analyze the question, the AI answer, and any reporter note, then return ONLY JSON matching this schema:
{
  "severity": "high" | "medium" | "low",
  "issue_description": "concise summary of the issue",
  "question": "the user question",
  "answer": "the AI answer or a concise excerpt"
}

Severity guide:
- "high": incorrect API/security/payment/data guidance, hallucinated facts, or harmful code bug
- "medium": partially incorrect, outdated, or missing key steps/citations
- "low": minor clarity, formatting, or tone issue

${reasonLine}Question:
${params.question.trim()}

AI Answer:
${params.answer.trim()}`;
}

async function requestGeminiFeedback(prompt: string): Promise<unknown> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: DEFAULT_GEMINI_MODEL,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: FEEDBACK_RESPONSE_SCHEMA,
      temperature: 0.1,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty feedback summary");
  }
  return JSON.parse(text) as unknown;
}

async function requestGroqFeedback(prompt: string): Promise<unknown> {
  const client = getGroqClient();
  const completion = await client.chat.completions.create({
    model: DEFAULT_GROQ_MODEL,
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0.1,
  });

  const text = completion.choices[0]?.message?.content?.trim();
  if (!text) {
    throw new Error("Groq returned an empty feedback summary");
  }
  return JSON.parse(text) as unknown;
}

/**
 * Validates raw AI feedback output with Zod, throwing a descriptive error if invalid.
 */
export function parseFeedbackSummary(raw: unknown): FeedbackSummary {
  const parsed = FeedbackSummaryZodSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid feedback summary from AI: ${issues}`);
  }
  return parsed.data;
}

/**
 * Calls Gemini (with Groq fallback) using responseSchema and validates the
 * resulting structured issue summary at runtime with Zod.
 */
export async function generateFeedbackSummary(params: {
  question: string;
  answer: string;
  reason?: string;
}): Promise<FeedbackSummary> {
  const prompt = buildFeedbackPrompt(params);
  let rawJson: unknown;

  try {
    rawJson = await requestGeminiFeedback(prompt);
  } catch (primaryError: unknown) {
    if (!shouldFallbackOnError(primaryError)) {
      throw primaryError;
    }
    try {
      rawJson = await requestGroqFeedback(prompt);
    } catch (fallbackError: unknown) {
      throw new AIProvidersExhaustedError({
        primaryProvider: "gemini",
        fallbackProvider: "groq",
        primaryError,
        fallbackError,
      });
    }
  }

  return parseFeedbackSummary(rawJson);
}
