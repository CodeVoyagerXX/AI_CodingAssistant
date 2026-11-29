export interface Message {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface GenerateResponseOptions {
  signal?: AbortSignal;
  model?: string;
  systemInstruction?: string;
  temperature?: number;
}

export interface AIProvider {
  name: string;
  generateResponseStream(
    messages: Message[],
    options?: GenerateResponseOptions,
  ): AsyncIterable<string>;
}
