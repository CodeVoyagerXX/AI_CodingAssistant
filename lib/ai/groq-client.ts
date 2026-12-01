import Groq from "groq-sdk";

let cachedClient: Groq | null = null;

/**
 * Returns a lazily initialized Groq client using GROQ_API_KEY.
 */
export function getGroqClient(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GROQ_API_KEY is not set. Add it to .env.local before calling Groq APIs.",
    );
  }
  if (!cachedClient) {
    cachedClient = new Groq({ apiKey });
  }
  return cachedClient;
}
