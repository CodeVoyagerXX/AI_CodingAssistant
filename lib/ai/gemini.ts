import { GoogleGenAI } from "@google/genai";
import { getGeminiClient } from "./gemini-client";
import type { AIProvider, GenerateResponseOptions, Message } from "./provider";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export class GeminiProvider implements AIProvider {
  name = "gemini";
  private readonly ai: GoogleGenAI | null;

  constructor(apiKey?: string) {
    this.ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
  }

  private getClient(): GoogleGenAI {
    return this.ai ?? getGeminiClient();
  }

  async *generateResponseStream(
    messages: Message[],
    options?: GenerateResponseOptions,
  ): AsyncIterable<string> {
    if (options?.signal?.aborted) {
      return;
    }

    const systemParts: string[] = [];
    if (options?.systemInstruction?.trim()) {
      systemParts.push(options.systemInstruction.trim());
    }

    const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
    for (const message of messages) {
      if (message.role === "system") {
        if (message.content.trim()) {
          systemParts.push(message.content.trim());
        }
        continue;
      }
      contents.push({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      });
    }

    const response = await this.getClient().models.generateContentStream({
      model: options?.model ?? DEFAULT_GEMINI_MODEL,
      contents,
      config: {
        systemInstruction:
          systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
        temperature: options?.temperature,
        abortSignal: options?.signal,
      },
    });

    for await (const chunk of response) {
      if (options?.signal?.aborted) {
        break;
      }
      if (chunk.text) {
        yield chunk.text;
      }
    }
  }
}
