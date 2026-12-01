import { Type, type Schema } from "@google/genai";
import {
  AIProvidersExhaustedError,
  shouldFallbackOnError,
} from "../ai/fallback";
import { DEFAULT_GEMINI_MODEL } from "../ai/gemini";
import { getGeminiClient } from "../ai/gemini-client";
import { DEFAULT_GROQ_MODEL } from "../ai/groq";
import { getGroqClient } from "../ai/groq-client";
import type { ProviderId } from "../ai/models";
import {
  MAX_EDITOR_LINES,
  applyEdits,
  applyStructuredEdits,
  formatCodeWithLineNumbers,
  validateEdits,
  type EditValidationResult,
  type StructuredEdit,
} from "./edits";

export {
  MAX_EDITOR_LINES,
  applyEdits,
  applyStructuredEdits,
  formatCodeWithLineNumbers,
  validateEdits,
  type EditValidationResult,
  type StructuredEdit,
};

export interface GenerateStructuredEditsResult {
  explanation: string;
  edits: StructuredEdit[];
  proposedCode: string;
  providerUsed: ProviderId;
}

export class InvalidAIEditsError extends Error {
  readonly details: string[];

  constructor(details: string[]) {
    super("AI returned an invalid edit, please try again.");
    this.name = "InvalidAIEditsError";
    this.details = details;
  }
}

export const EDIT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    explanation: {
      type: Type.STRING,
      description: "Clear explanation of what was changed and why.",
    },
    edits: {
      type: Type.ARRAY,
      description:
        "Minimal, non-overlapping line-range edits. Line numbers are 1-based and inclusive.",
      items: {
        type: Type.OBJECT,
        properties: {
          startLine: {
            type: Type.INTEGER,
            description:
              "Start line number. Line numbers are 1-based and inclusive.",
          },
          endLine: {
            type: Type.INTEGER,
            description:
              "End line number. Line numbers are 1-based and inclusive.",
          },
          originalLines: {
            type: Type.STRING,
            description:
              "Exact original code lines currently at startLine..endLine (without line-number prefixes)",
          },
          replacement: {
            type: Type.STRING,
            description:
              "New code lines to replace lines startLine..endLine (without line-number prefixes)",
          },
        },
        required: ["startLine", "endLine", "originalLines", "replacement"],
      },
    },
  },
  required: ["explanation", "edits"],
};

export interface LineSelection {
  startLine: number;
  endLine: number;
}

function buildEditPrompt(params: {
  code: string;
  prompt: string;
  language?: string;
  documentationContext?: string;
  selection?: LineSelection;
}): string {
  const lineCount = params.code.split(/\r?\n/).length;
  const languageLabel = params.language?.trim() || "text";
  const docSection = params.documentationContext?.trim()
    ? `\nProject documentation context (use this when checking API contracts, endpoints, or conventions):\n${params.documentationContext.trim()}\n`
    : "";
  const selectionSection = params.selection
    ? `\nThe user selected lines ${params.selection.startLine}-${params.selection.endLine}. The instruction applies to those lines: every edit's startLine and endLine MUST be within ${params.selection.startLine}..${params.selection.endLine}. Do not edit any other line.\n`
    : "";

  return `You are an expert code editor assistant.
Inspect the ${languageLabel} code below (total lines: ${lineCount}; lines are prefixed with "N: " showing their 1-based line number).
Return ONLY valid JSON matching the schema:
{
  "explanation": "string",
  "edits": [
    {
      "startLine": 1,
      "endLine": 1,
      "originalLines": "exact text of lines startLine..endLine",
      "replacement": "new code to replace lines startLine..endLine"
    }
  ]
}
Rules:
- Line numbers are 1-based and inclusive (between 1 and ${lineCount}).
- originalLines must match the exact existing code at lines startLine..endLine (without the "N: " prefix).
- Keep edits minimal and non-overlapping.
- Do NOT include the "N: " line-number prefix inside "originalLines" or "replacement".
${docSection}${selectionSection}
User instruction:
${params.prompt.trim()}

Code:
${formatCodeWithLineNumbers(params.code)}`;
}

async function requestGeminiEdits(prompt: string): Promise<unknown> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: DEFAULT_GEMINI_MODEL,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: EDIT_RESPONSE_SCHEMA,
      temperature: 0.1,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty structured-edit response");
  }
  return JSON.parse(text) as unknown;
}

async function requestGroqEdits(prompt: string): Promise<unknown> {
  const client = getGroqClient();
  const completion = await client.chat.completions.create({
    model: DEFAULT_GROQ_MODEL,
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0.1,
  });

  const text = completion.choices[0]?.message?.content?.trim();
  if (!text) {
    throw new Error("Groq returned an empty structured-edit response");
  }
  return JSON.parse(text) as unknown;
}

/**
 * Generates schema-enforced structured code edits via Gemini (falling back to
 * Groq on 429/provider errors), validates all returned line ranges, and
 * computes `proposedCode` by applying edits back-to-front.
 */
export async function generateStructuredEdits(params: {
  code: string;
  prompt: string;
  language?: string;
  documentationContext?: string;
  selection?: LineSelection;
}): Promise<GenerateStructuredEditsResult> {
  const lineCount = params.code.split(/\r?\n/).length;
  if (lineCount > MAX_EDITOR_LINES) {
    throw new Error(
      `File exceeds the ${MAX_EDITOR_LINES}-line limit (${lineCount} lines). Please select or paste a smaller portion.`,
    );
  }

  const fullPrompt = buildEditPrompt(params);

  let rawJson: unknown;
  let providerUsed: ProviderId = "gemini";

  try {
    rawJson = await requestGeminiEdits(fullPrompt);
  } catch (primaryError: unknown) {
    if (!shouldFallbackOnError(primaryError)) {
      throw primaryError;
    }
    try {
      rawJson = await requestGroqEdits(fullPrompt);
      providerUsed = "groq";
    } catch (fallbackError: unknown) {
      throw new AIProvidersExhaustedError({
        primaryProvider: "gemini",
        fallbackProvider: "groq",
        primaryError,
        fallbackError,
      });
    }
  }

  if (typeof rawJson !== "object" || rawJson === null) {
    throw new InvalidAIEditsError(["AI response was not a JSON object"]);
  }

  const record = rawJson as { explanation?: unknown; edits?: unknown };
  if (typeof record.explanation !== "string") {
    throw new InvalidAIEditsError(["AI response missing 'explanation' string"]);
  }

  const validation = validateEdits(params.code, record.edits);
  if (!validation.valid) {
    throw new InvalidAIEditsError(validation.errors);
  }

  if (params.selection) {
    const { startLine, endLine } = params.selection;
    const outside = validation.edits
      .map((edit, i) => ({ edit, i }))
      .filter(
        ({ edit }) => edit.startLine < startLine || edit.endLine > endLine,
      )
      .map(
        ({ edit, i }) =>
          `Edit #${i + 1} (lines ${edit.startLine}-${edit.endLine}) is outside the selected lines ${startLine}-${endLine}`,
      );
    if (outside.length > 0) {
      throw new InvalidAIEditsError(outside);
    }
  }

  const proposedCode = applyEdits(params.code, validation.edits);

  return {
    explanation: record.explanation,
    edits: validation.edits,
    proposedCode,
    providerUsed,
  };
}
