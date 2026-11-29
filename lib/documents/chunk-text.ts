import type { ExtractedDocument, ExtractedSegment } from "./extract-text";

export const DEFAULT_CHUNK_SIZE = 1000;
export const DEFAULT_CHUNK_OVERLAP = 150;

export interface ChunkOptions {
  /** Target maximum characters per chunk. Defaults to 1000. */
  chunkSize?: number;
  /** Overlapping characters carried over from the previous chunk. Defaults to 150. */
  overlap?: number;
}

export interface TextChunk {
  chunkIndex: number;
  content: string;
  startOffset: number;
  endOffset: number;
}

export interface DocumentChunk extends TextChunk {
  documentName: string;
  sectionName: string | null;
  pageNumber: number | null;
}

interface TextSpan {
  start: number;
  end: number;
}

const PARAGRAPH_BREAK_REGEX = /\r?\n[ \t]*\r?\n+/g;

/**
 * Finds the nearest whitespace boundary before `maxEnd` within `[minStart, maxEnd]`.
 */
function findWordBoundaryBefore(
  text: string,
  minStart: number,
  maxEnd: number,
): number {
  for (let i = maxEnd; i > minStart; i--) {
    if (/\s/.test(text[i - 1])) {
      return i;
    }
  }
  return maxEnd;
}

/**
 * Advances `targetStart` to the next non-whitespace token boundary before `maxEnd`
 * so overlapped chunks do not start mid-word when avoidable.
 */
function snapOverlapStart(
  text: string,
  targetStart: number,
  maxEnd: number,
): number {
  let cursor = targetStart;
  while (cursor < maxEnd && !/\s/.test(text[cursor])) {
    cursor++;
  }
  while (cursor < maxEnd && /\s/.test(text[cursor])) {
    cursor++;
  }
  return cursor < maxEnd ? cursor : targetStart;
}

/**
 * Splits `text` on paragraph boundaries (`\n\n`) and breaks any oversized
 * paragraph into spans that fit within `maxPieceSize`.
 */
function splitIntoParagraphSpans(
  text: string,
  maxPieceSize: number,
): TextSpan[] {
  const spans: TextSpan[] = [];
  let cursor = 0;

  const pushSpan = (rawStart: number, rawEnd: number) => {
    const slice = text.slice(rawStart, rawEnd);
    const leading = slice.length - slice.trimStart().length;
    const trailing = slice.length - slice.trimEnd().length;
    const start = rawStart + leading;
    const end = rawEnd - trailing;

    if (start >= end) return;

    if (end - start <= maxPieceSize) {
      spans.push({ start, end });
      return;
    }

    let pos = start;
    while (pos < end) {
      if (end - pos <= maxPieceSize) {
        spans.push({ start: pos, end });
        break;
      }
      const splitEnd = findWordBoundaryBefore(
        text,
        pos + Math.floor(maxPieceSize * 0.5),
        pos + maxPieceSize,
      );
      const trimmedEnd =
        text.slice(pos, splitEnd).trimEnd().length + pos;
      spans.push({
        start: pos,
        end: trimmedEnd > pos ? trimmedEnd : splitEnd,
      });
      pos = splitEnd;
      while (pos < end && /\s/.test(text[pos])) {
        pos++;
      }
    }
  };

  for (const match of text.matchAll(PARAGRAPH_BREAK_REGEX)) {
    const matchIndex = match.index ?? 0;
    pushSpan(cursor, matchIndex);
    cursor = matchIndex + match[0].length;
  }
  pushSpan(cursor, text.length);

  return spans;
}

/**
 * Splits full text into paragraph-merged chunks (~1000 chars) with overlap
 * (100-200 chars) and recorded character offsets.
 */
export function chunkText(
  text: string,
  options: ChunkOptions = {},
): TextChunk[] {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const overlap = options.overlap ?? DEFAULT_CHUNK_OVERLAP;

  if (chunkSize <= 0) {
    throw new RangeError("chunkSize must be greater than 0");
  }
  if (overlap < 0 || overlap >= chunkSize) {
    throw new RangeError("overlap must be >= 0 and less than chunkSize");
  }
  if (text.trim().length === 0) {
    return [];
  }

  const maxPieceSize = Math.max(1, chunkSize - overlap);
  const spans = splitIntoParagraphSpans(text, maxPieceSize);
  if (spans.length === 0) {
    return [];
  }

  const chunks: TextChunk[] = [];
  let chunkStart = spans[0].start;
  let chunkEnd = spans[0].end;

  const emitChunk = () => {
    const content = text.slice(chunkStart, chunkEnd).trim();
    if (content.length > 0) {
      chunks.push({
        chunkIndex: chunks.length,
        content,
        startOffset: chunkStart,
        endOffset: chunkEnd,
      });
    }
  };

  for (let i = 1; i < spans.length; i++) {
    const span = spans[i];
    if (span.end - chunkStart <= chunkSize) {
      chunkEnd = span.end;
      continue;
    }

    emitChunk();

    if (overlap > 0) {
      const rawOverlapStart = Math.max(chunkStart, chunkEnd - overlap);
      const snappedStart = snapOverlapStart(text, rawOverlapStart, chunkEnd);
      // Ensure adding the next span keeps total chunk length <= chunkSize.
      const minStartForSpan = Math.max(0, span.end - chunkSize);
      chunkStart =
        minStartForSpan >= chunkEnd
          ? span.start
          : Math.max(snappedStart, minStartForSpan);
    } else {
      chunkStart = span.start;
    }
    chunkEnd = span.end;
  }

  emitChunk();
  return chunks;
}

/**
 * Finds the extraction segment containing `offset` (or the nearest preceding
 * segment) to backfill section names and page numbers onto chunks.
 */
function findSegmentForOffset(
  segments: ExtractedSegment[],
  offset: number,
): ExtractedSegment | undefined {
  let fallback: ExtractedSegment | undefined;

  for (const segment of segments) {
    if (offset >= segment.startOffset && offset <= segment.endOffset) {
      return segment;
    }
    if (segment.startOffset <= offset) {
      fallback = segment;
    } else {
      break;
    }
  }

  return fallback ?? segments[0];
}

/**
 * Chunks an extracted PDF or Markdown document and backfills citation metadata
 * (`documentName`, `sectionName`, `pageNumber`) using each chunk's `startOffset`.
 */
export function chunkDocument(
  document: ExtractedDocument,
  options: ChunkOptions = {},
): DocumentChunk[] {
  const chunks = chunkText(document.text, options);

  return chunks.map((chunk) => {
    const matchedSegment = findSegmentForOffset(
      document.segments,
      chunk.startOffset,
    );

    return {
      ...chunk,
      documentName: document.documentName,
      sectionName: matchedSegment?.sectionName ?? null,
      pageNumber: matchedSegment?.pageNumber ?? null,
    };
  });
}
