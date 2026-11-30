export const MAX_EDITOR_LINES = 2000;

export interface StructuredEdit {
  startLine: number;
  endLine: number;
  originalLines?: string;
  replacement: string;
}

export interface EditValidationResult {
  valid: boolean;
  errors: string[];
  edits: StructuredEdit[];
}

/**
 * Prefixes each line with its 1-based line number so the model returns accurate line ranges.
 */
export function formatCodeWithLineNumbers(code: string): string {
  const lines = code.split(/\r?\n/);
  return lines.map((line, index) => `${index + 1}: ${line}`).join("\n");
}

function normalizeForLineMatch(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .join("\n");
}

/**
 * Validates AI-returned edits against the original code's line bounds,
 * overlap rules, and expected original line contents.
 */
export function validateEdits(
  originalCode: string,
  edits: unknown,
): EditValidationResult {
  if (!Array.isArray(edits)) {
    return {
      valid: false,
      errors: ["AI response 'edits' must be an array"],
      edits: [],
    };
  }

  const lines = originalCode.split(/\r?\n/);
  const totalLines = lines.length;
  const errors: string[] = [];
  const validatedEdits: StructuredEdit[] = [];

  for (let i = 0; i < edits.length; i++) {
    const item = edits[i];
    if (typeof item !== "object" || item === null) {
      errors.push(`Edit #${i + 1} is not an object`);
      continue;
    }

    const candidate = item as {
      startLine?: unknown;
      endLine?: unknown;
      originalLines?: unknown;
      replacement?: unknown;
    };

    if (
      typeof candidate.startLine !== "number" ||
      !Number.isInteger(candidate.startLine) ||
      typeof candidate.endLine !== "number" ||
      !Number.isInteger(candidate.endLine)
    ) {
      errors.push(`Edit #${i + 1} has non-integer line numbers`);
      continue;
    }

    const startLine = candidate.startLine;
    const endLine = candidate.endLine;

    if (startLine < 1 || endLine < startLine || endLine > totalLines) {
      errors.push(
        `Edit range [${startLine}, ${endLine}] is outside file (1-${totalLines})`,
      );
      continue;
    }

    if (typeof candidate.replacement !== "string") {
      errors.push(
        `Edit [${startLine}, ${endLine}] is missing string 'replacement'`,
      );
      continue;
    }

    if (typeof candidate.originalLines === "string") {
      const actualSlice = lines.slice(startLine - 1, endLine).join("\n");
      if (
        normalizeForLineMatch(actualSlice) !==
        normalizeForLineMatch(candidate.originalLines)
      ) {
        errors.push(
          `Edit [${startLine}, ${endLine}] originalLines does not match original code`,
        );
        continue;
      }
    }

    const overlaps = validatedEdits.some(
      (accepted) =>
        startLine <= accepted.endLine && endLine >= accepted.startLine,
    );
    if (overlaps) {
      errors.push(`Edit [${startLine}, ${endLine}] overlaps another edit`);
      continue;
    }

    validatedEdits.push({
      startLine,
      endLine,
      originalLines:
        typeof candidate.originalLines === "string"
          ? candidate.originalLines
          : undefined,
      replacement: candidate.replacement,
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors, edits: [] };
  }

  validatedEdits.sort((a, b) => a.startLine - b.startLine);
  return { valid: true, errors: [], edits: validatedEdits };
}

/**
 * Applies validated 1-based inclusive edits from back to front (descending startLine)
 * so earlier edits never shift later line numbers.
 */
export function applyEdits(
  originalCode: string,
  edits: StructuredEdit[],
): string {
  if (edits.length === 0) {
    return originalCode;
  }

  const lineEnding = originalCode.includes("\r\n") ? "\r\n" : "\n";
  let lines = originalCode.split(/\r?\n/);

  const sorted = [...edits].sort((a, b) => b.startLine - a.startLine);
  for (const edit of sorted) {
    if (
      edit.startLine < 1 ||
      edit.endLine < edit.startLine ||
      edit.endLine > lines.length
    ) {
      throw new Error(
        `Cannot apply out-of-bounds edit (${edit.startLine}-${edit.endLine})`,
      );
    }
    const before = lines.slice(0, edit.startLine - 1);
    const after = lines.slice(edit.endLine);
    const replacementLines = edit.replacement.split(/\r?\n/);
    lines = [...before, ...replacementLines, ...after];
  }

  return lines.join(lineEnding);
}

export const applyStructuredEdits = applyEdits;
