import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFParse } from "pdf-parse";

export type DocumentFileType = "pdf" | "markdown";

export interface ExtractedSegment {
  content: string;
  documentName: string;
  sectionName: string | null;
  pageNumber: number | null;
  startOffset: number;
  endOffset: number;
}

export interface ExtractedDocument {
  documentName: string;
  fileType: DocumentFileType;
  text: string;
  pageCount: number | null;
  segments: ExtractedSegment[];
}

const HEADING_REGEX = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_REGEX = /^(`{3,}|~{3,})/;

/**
 * Extracts full text and per-page text segments from a PDF buffer using pdf-parse v2.
 */
export async function extractPdfText(
  buffer: Buffer | Uint8Array,
): Promise<{
  text: string;
  totalPages: number;
  pages: Array<{ pageNumber: number; text: string }>;
}> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return {
      text: result.text,
      totalPages: result.total,
      pages: result.pages.map((page) => ({
        pageNumber: page.num,
        text: page.text.trim(),
      })),
    };
  } finally {
    await parser.destroy();
  }
}

/**
 * Extracts text and page-numbered citation segments from a PDF buffer.
 */
export async function extractPdfDocument(
  buffer: Buffer | Uint8Array,
  documentName: string,
): Promise<ExtractedDocument> {
  const { totalPages, pages } = await extractPdfText(buffer);
  const nonEmptyPages = pages.filter((page) => page.text.length > 0);

  const segments: ExtractedSegment[] = [];
  let cursor = 0;

  for (const page of nonEmptyPages) {
    if (segments.length > 0) {
      cursor += 2; // "\n\n" separator between pages in combined text
    }
    const startOffset = cursor;
    const endOffset = startOffset + page.text.length;
    segments.push({
      content: page.text,
      documentName,
      sectionName: null,
      pageNumber: page.pageNumber,
      startOffset,
      endOffset,
    });
    cursor = endOffset;
  }

  const text = segments.map((segment) => segment.content).join("\n\n");

  return {
    documentName,
    fileType: "pdf",
    text,
    pageCount: totalPages,
    segments,
  };
}

/**
 * Splits Markdown text into section-aware segments using `#` headings for citation metadata.
 */
export function extractMarkdownDocument(
  content: string,
  documentName: string,
): ExtractedDocument {
  const segments: ExtractedSegment[] = [];

  let currentSection: string | null = null;
  let segmentStartOffset: number | null = null;
  let segmentEndOffset = 0;
  let activeFence: string | null = null;

  const flushSegment = () => {
    if (segmentStartOffset === null) return;
    const rawSlice = content.slice(segmentStartOffset, segmentEndOffset);
    const trimmed = rawSlice.trim();
    if (trimmed.length > 0) {
      const leadingTrim = rawSlice.length - rawSlice.trimStart().length;
      const trailingTrim = rawSlice.length - rawSlice.trimEnd().length;
      segments.push({
        content: trimmed,
        documentName,
        sectionName: currentSection,
        pageNumber: null,
        startOffset: segmentStartOffset + leadingTrim,
        endOffset: segmentEndOffset - trailingTrim,
      });
    }
    segmentStartOffset = null;
  };

  let cursor = 0;
  while (cursor < content.length) {
    const newlineIdx = content.indexOf("\n", cursor);
    const lineEnd = newlineIdx === -1 ? content.length : newlineIdx;
    const line = content.slice(cursor, lineEnd).replace(/\r$/, "");
    const nextCursor = newlineIdx === -1 ? content.length : newlineIdx + 1;

    const fenceMatch = line.trimStart().match(FENCE_REGEX);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!activeFence) {
        activeFence = marker;
      } else if (activeFence === marker) {
        activeFence = null;
      }
      if (segmentStartOffset === null) segmentStartOffset = cursor;
      segmentEndOffset = lineEnd;
      cursor = nextCursor;
      continue;
    }

    if (!activeFence) {
      const headingMatch = line.match(HEADING_REGEX);
      if (headingMatch) {
        flushSegment();
        currentSection = headingMatch[2].trim();
        segmentStartOffset = cursor;
        segmentEndOffset = lineEnd;
        cursor = nextCursor;
        continue;
      }
    }

    if (segmentStartOffset === null) segmentStartOffset = cursor;
    segmentEndOffset = lineEnd;
    cursor = nextCursor;
  }

  flushSegment();

  return {
    documentName,
    fileType: "markdown",
    text: content,
    pageCount: null,
    segments,
  };
}

/**
 * Detects supported document types (.pdf, .md, .markdown) from filename or MIME type.
 */
export function resolveDocumentType(
  documentName: string,
  mimeType?: string,
): DocumentFileType {
  const ext = path.extname(documentName).toLowerCase();
  const normalizedMime = mimeType?.toLowerCase().split(";")[0].trim();

  if (ext === ".pdf" || normalizedMime === "application/pdf") {
    return "pdf";
  }
  if (
    ext === ".md" ||
    ext === ".markdown" ||
    normalizedMime === "text/markdown" ||
    normalizedMime === "text/x-markdown"
  ) {
    return "markdown";
  }

  throw new Error(
    `Unsupported document type for "${documentName}". Expected PDF (.pdf) or Markdown (.md, .markdown).`,
  );
}

/**
 * Extracts text and citation segments from an in-memory PDF or Markdown buffer.
 */
export async function extractDocumentFromBuffer(options: {
  buffer: Buffer;
  documentName: string;
  mimeType?: string;
}): Promise<ExtractedDocument> {
  const fileType = resolveDocumentType(options.documentName, options.mimeType);

  if (fileType === "pdf") {
    return extractPdfDocument(options.buffer, options.documentName);
  }

  return extractMarkdownDocument(
    options.buffer.toString("utf-8"),
    options.documentName,
  );
}

/**
 * Reads a PDF or Markdown file from disk and extracts its text and citation segments.
 */
export async function extractDocumentFromFile(
  filePath: string,
): Promise<ExtractedDocument> {
  const buffer = await readFile(filePath);
  const documentName = path.basename(filePath);
  return extractDocumentFromBuffer({ buffer, documentName });
}
