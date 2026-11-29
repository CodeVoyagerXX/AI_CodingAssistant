import { getGeminiClient } from "../ai/gemini-client";

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;
const EMBEDDING_BATCH_SIZE = 50;

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

/**
 * Generates embeddings for a list of strings using Gemini Embedding (768 dims).
 */
export async function embedTexts(
  texts: string[],
  taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT",
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const ai = getGeminiClient();
  const vectors: number[][] = [];

  for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
    const response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: batch,
      config: {
        taskType,
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });

    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== batch.length) {
      throw new Error(
        `Expected ${batch.length} embeddings from ${EMBEDDING_MODEL}, got ${embeddings.length}.`,
      );
    }

    for (const item of embeddings) {
      if (!item.values || item.values.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Invalid embedding vector length: expected ${EMBEDDING_DIMENSIONS}, got ${item.values?.length ?? 0}.`,
        );
      }
      vectors.push(item.values);
    }
  }

  return vectors;
}

/**
 * Generates a 768-dimension embedding for a single document chunk or string.
 */
export async function embedText(
  text: string,
  taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT",
): Promise<number[]> {
  const [vector] = await embedTexts([text], taskType);
  return vector;
}

/**
 * Generates a 768-dimension query embedding with taskType RETRIEVAL_QUERY.
 */
export async function embedQuery(query: string): Promise<number[]> {
  return embedText(query, "RETRIEVAL_QUERY");
}
