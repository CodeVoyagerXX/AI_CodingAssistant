import Groq from "groq-sdk";
import type { AIProvider, GenerateResponseOptions, Message } from "./provider";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

export class GroqProvider implements AIProvider {
  name = "groq";
  private client: Groq | null;

  constructor(apiKey?: string) {
    this.client = apiKey ? new Groq({ apiKey }) : null;
  }

  private getClient(): Groq {
    if (this.client) {
      return this.client;
    }
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new Error(
        "GROQ_API_KEY is not set. Add it to .env.local before calling Groq APIs.",
      );
    }
    this.client = new Groq({ apiKey });
    return this.client;
  }

  async *generateResponseStream(
    messages: Message[],
    options?: GenerateResponseOptions,
  ): AsyncIterable<string> {
    if (options?.signal?.aborted) {
      return;
    }

    const formattedMessages: Message[] = options?.systemInstruction?.trim()
      ? [
          { role: "system", content: options.systemInstruction.trim() },
          ...messages,
        ]
      : messages;

    const stream = await this.getClient().chat.completions.create(
      {
        model: options?.model ?? DEFAULT_GROQ_MODEL,
        messages: formattedMessages,
        temperature: options?.temperature,
        stream: true,
      },
      {
        signal: options?.signal,
      },
    );

    for await (const chunk of stream) {
      if (options?.signal?.aborted) {
        break;
      }
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        yield content;
      }
    }
  }
}
