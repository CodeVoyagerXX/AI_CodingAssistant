import type { SupabaseClient } from "@supabase/supabase-js";
import { chunkDocument, type ChunkOptions, type DocumentChunk } from "./chunk-text";
import { embedTexts } from "./embeddings";
import { extractDocumentFromBuffer } from "./extract-text";

const INSERT_BATCH_SIZE = 100;

export interface DocumentChunkInsertRow {
  project_id: string | number;
  document_name: string;
  page_number: number | null;
  section_name: string | null;
  content: string;
  embedding: number[];
}

export interface StoreDocumentChunksOptions {
  supabase: SupabaseClient;
  projectId: string | number;
  chunks: DocumentChunk[];
}

export interface StoreDocumentChunksResult {
  insertedCount: number;
}

/**
 * Generates RETRIEVAL_DOCUMENT embeddings for document chunks and inserts them
 * into Supabase's `document_chunks` table.
 */
export async function storeDocumentChunks({
  supabase,
  projectId,
  chunks,
}: StoreDocumentChunksOptions): Promise<StoreDocumentChunksResult> {
  if (chunks.length === 0) {
    return { insertedCount: 0 };
  }

  const embeddings = await embedTexts(
    chunks.map((chunk) => chunk.content),
    "RETRIEVAL_DOCUMENT",
  );

  const rows: DocumentChunkInsertRow[] = chunks.map((chunk, index) => ({
    project_id: projectId,
    document_name: chunk.documentName,
    page_number: chunk.pageNumber,
    section_name: chunk.sectionName,
    content: chunk.content,
    embedding: embeddings[index],
  }));

  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const batch = rows.slice(i, i + INSERT_BATCH_SIZE);
    const { error } = await supabase.from("document_chunks").insert(batch);
    if (error) {
      throw new Error(`Failed to store document chunks: ${error.message}`);
    }
  }

  return { insertedCount: rows.length };
}

export interface IndexDocumentOptions {
  supabase: SupabaseClient;
  projectId: string | number;
  buffer: Buffer;
  documentName: string;
  mimeType?: string;
  chunkOptions?: ChunkOptions;
}

export interface IndexDocumentResult {
  documentName: string;
  chunkCount: number;
  insertedCount: number;
}

/**
 * End-to-end ingestion helper: extract text -> chunk -> embed -> store in `document_chunks`.
 */
export async function indexDocument({
  supabase,
  projectId,
  buffer,
  documentName,
  mimeType,
  chunkOptions,
}: IndexDocumentOptions): Promise<IndexDocumentResult> {
  const extracted = await extractDocumentFromBuffer({
    buffer,
    documentName,
    mimeType,
  });
  const chunks = chunkDocument(extracted, chunkOptions);
  const { insertedCount } = await storeDocumentChunks({
    supabase,
    projectId,
    chunks,
  });

  return {
    documentName: extracted.documentName,
    chunkCount: chunks.length,
    insertedCount,
  };
}
