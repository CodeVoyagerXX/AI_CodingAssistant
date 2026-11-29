import { getGeminiClient } from "../ai/gemini-client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { embedQuery } from "./embeddings";

export const RAG_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_MATCH_THRESHOLD = 0.5;
export const DEFAULT_MATCH_COUNT = 5;
export const NO_CONTEXT_ANSWER =
  "I couldn't find this information in the project's documentation, so I won't guess.";

const RAG_SYSTEM_PROMPT = `You are a documentation assistant. Answer the question ONLY using the context below.
If the context does not contain the answer, say exactly: "${NO_CONTEXT_ANSWER}"
Answer with citations in the format [document_name, page/section].`;

interface MatchDocumentChunkRow {
  id: number | string;
  document_name: string;
  page_number: number | null;
  section_name: string | null;
  content: string;
  similarity: number;
}

export interface RetrievedChunk {
  id: number | string;
  documentName: string;
  pageNumber: number | null;
  sectionName: string | null;
  content: string;
  similarity: number;
}

export interface Citation {
  documentName: string;
  pageNumber: number | null;
  sectionName: string | null;
  relevantText: string;
  similarity: number;
  locationLabel: string;
}

export interface RetrieveChunksOptions {
  supabase: SupabaseClient;
  projectId: string | number;
  query: string;
  matchThreshold?: number;
  matchCount?: number;
}

export interface RagAnswerResult {
  answer: string;
  citations: Citation[];
  retrievedChunks: RetrievedChunk[];
}

/**
 * Formats page number and/or section name into a human-readable citation label.
 */
export function formatCitationLocation(
  pageNumber: number | null,
  sectionName: string | null,
): string {
  if (pageNumber !== null && sectionName) {
    return `page ${pageNumber}, ${sectionName}`;
  }
  if (pageNumber !== null) {
    return `page ${pageNumber}`;
  }
  if (sectionName) {
    return sectionName;
  }
  return "general";
}

/**
 * Embeds the user's question with RETRIEVAL_QUERY and fetches matching project
 * chunks via Supabase's `match_document_chunks` RPC function.
 */
export async function retrieveDocumentChunks({
  supabase,
  projectId,
  query,
  matchThreshold = DEFAULT_MATCH_THRESHOLD,
  matchCount = DEFAULT_MATCH_COUNT,
}: RetrieveChunksOptions): Promise<RetrievedChunk[]> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return [];
  }

  const queryEmbedding = await embedQuery(trimmedQuery);

  const { data, error } = await supabase.rpc("match_document_chunks", {
    query_embedding: queryEmbedding,
    match_threshold: matchThreshold,
    match_count: matchCount,
    filter_project_id: projectId,
  });

  if (error) {
    throw new Error(`Failed to retrieve document chunks: ${error.message}`);
  }

  const rows = (data ?? []) as MatchDocumentChunkRow[];
  return rows.map((row) => ({
    id: row.id,
    documentName: row.document_name,
    pageNumber: row.page_number,
    sectionName: row.section_name,
    content: row.content,
    similarity: row.similarity,
  }));
}

/**
 * Builds the context-grounded prompt sent to Gemini Flash-Lite.
 */
export function buildRagPrompt(
  chunks: RetrievedChunk[],
  question: string,
): string {
  const formattedContext = chunks
    .map((chunk, index) => {
      const location = formatCitationLocation(
        chunk.pageNumber,
        chunk.sectionName,
      );
      return `[chunk ${index + 1}: ${chunk.documentName}, ${location}, ${chunk.content}]`;
    })
    .join("\n\n");

  return `Context:
${formattedContext}

Question: ${question}

Answer with citations in the format [document_name, page/section].`;
}

/**
 * Runs retrieval + citation-backed answer generation. If no chunks match,
 * returns NO_CONTEXT_ANSWER deterministically without calling the model.
 */
export async function answerWithRag({
  supabase,
  projectId,
  question,
  matchThreshold = DEFAULT_MATCH_THRESHOLD,
  matchCount = DEFAULT_MATCH_COUNT,
}: {
  supabase: SupabaseClient;
  projectId: string | number;
  question: string;
  matchThreshold?: number;
  matchCount?: number;
}): Promise<RagAnswerResult> {
  const retrievedChunks = await retrieveDocumentChunks({
    supabase,
    projectId,
    query: question,
    matchThreshold,
    matchCount,
  });

  if (retrievedChunks.length === 0) {
    return {
      answer: NO_CONTEXT_ANSWER,
      citations: [],
      retrievedChunks: [],
    };
  }

  const ai = getGeminiClient();
  const prompt = buildRagPrompt(retrievedChunks, question.trim());

  const response = await ai.models.generateContent({
    model: RAG_MODEL,
    contents: prompt,
    config: {
      systemInstruction: RAG_SYSTEM_PROMPT,
      temperature: 0.2,
    },
  });

  const answer = response.text?.trim() || NO_CONTEXT_ANSWER;

  if (
    answer === NO_CONTEXT_ANSWER ||
    answer.toLowerCase().includes("couldn't find this information in the project's documentation")
  ) {
    return {
      answer: NO_CONTEXT_ANSWER,
      citations: [],
      retrievedChunks,
    };
  }

  const citations: Citation[] = retrievedChunks.map((chunk) => ({
    documentName: chunk.documentName,
    pageNumber: chunk.pageNumber,
    sectionName: chunk.sectionName,
    relevantText: chunk.content,
    similarity: chunk.similarity,
    locationLabel: formatCitationLocation(chunk.pageNumber, chunk.sectionName),
  }));

  return {
    answer,
    citations,
    retrievedChunks,
  };
}
