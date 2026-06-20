import type { ResolveResult } from "../shared/types.js";
import { flattenPageText as flattenNorm } from "../normalizer/index.js";
import { MAX_CONTEXT_CHARS } from "../shared/config.js";

export { flattenPageText } from "../normalizer/index.js";

/**
 * Find all start offsets of needle in haystack. Both must already be normalized.
 * Shared helper: also used by selection-capture/orchestrate.ts.
 */
export function findAllOffsets(haystack: string, needle: string): number[] {
  if (needle.length === 0) return [];
  const offsets: number[] = [];
  let start = 0;
  while (start <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, start);
    if (idx === -1) break;
    offsets.push(idx);
    start = idx + 1;
  }
  return offsets;
}

/**
 * Extract the prefix context of length `len` ending just before `offset`.
 */
function extractPrefix(pageText: string, offset: number, len: number): string {
  return pageText.slice(Math.max(0, offset - len), offset);
}

/**
 * Extract the suffix context of length `len` starting just after `offset + selectedLen`.
 */
function extractSuffix(pageText: string, offset: number, selectedLen: number, len: number): string {
  return pageText.slice(offset + selectedLen, offset + selectedLen + len);
}

/**
 * Minimize prefix/suffix context to the shortest window that uniquely identifies
 * the occurrence at occurrenceOffset within pageText.
 * Both pageText and selectedText must already be normalized.
 * Grows prefix and suffix together from 0 up to maxWindow until unique.
 *
 * @param pageText - Fully normalized page text
 * @param selectedText - Normalized selected text (already present in pageText at occurrenceOffset)
 * @param occurrenceOffset - Byte offset of the target occurrence in pageText
 * @param maxWindow - Maximum chars for prefix or suffix (default: MAX_CONTEXT_CHARS = 32)
 */
export function minimizeContext(
  pageText: string,
  selectedText: string,
  occurrenceOffset: number,
  maxWindow: number = MAX_CONTEXT_CHARS,
): { prefix: string; suffix: string } {
  const allOffsets = findAllOffsets(pageText, selectedText);

  // If only one occurrence exists, no context needed
  if (allOffsets.length <= 1) {
    return { prefix: "", suffix: "" };
  }

  // Grow window from 1 to maxWindow until the (prefix+selected+suffix) triple is unique
  for (let window = 1; window <= maxWindow; window++) {
    const targetPrefix = extractPrefix(pageText, occurrenceOffset, window);
    const targetSuffix = extractSuffix(pageText, occurrenceOffset, selectedText.length, window);

    const matches = allOffsets.filter((off) => {
      const p = extractPrefix(pageText, off, window);
      const s = extractSuffix(pageText, off, selectedText.length, window);
      return p === targetPrefix && s === targetSuffix;
    });

    if (matches.length === 1) {
      return { prefix: targetPrefix, suffix: targetSuffix };
    }
  }

  // Could not achieve uniqueness within maxWindow — return full window context
  return {
    prefix: extractPrefix(pageText, occurrenceOffset, maxWindow),
    suffix: extractSuffix(pageText, occurrenceOffset, selectedText.length, maxWindow),
  };
}

/**
 * Resolve a normalized anchor against page text.
 * Finds all occurrences of selectedTextNorm, filters by prefix/suffix context,
 * returns matched (exactly 1), unmatched (0), or ambiguous (>1).
 *
 * All inputs must already be normalized via normalize().
 *
 * @param pageText - Normalized page text
 * @param selectedTextNorm - Normalized selected text to find
 * @param prefixNorm - Normalized prefix context (may be empty)
 * @param suffixNorm - Normalized suffix context (may be empty)
 */
export function resolveAnchor(
  pageText: string,
  selectedTextNorm: string,
  prefixNorm: string,
  suffixNorm: string,
): ResolveResult {
  if (selectedTextNorm.length === 0) {
    return { status: "unmatched" };
  }

  const allOffsets = findAllOffsets(pageText, selectedTextNorm);
  if (allOffsets.length === 0) {
    return { status: "unmatched" };
  }

  // Filter by prefix/suffix context
  const prefixLen = prefixNorm.length;
  const suffixLen = suffixNorm.length;

  const candidates = allOffsets.filter((off) => {
    const actualPrefix = extractPrefix(pageText, off, prefixLen);
    const actualSuffix = extractSuffix(pageText, off, selectedTextNorm.length, suffixLen);
    return actualPrefix === prefixNorm && actualSuffix === suffixNorm;
  });

  if (candidates.length === 1) {
    return {
      status: "matched",
      offset: candidates[0],
      length: selectedTextNorm.length,
    };
  }

  if (candidates.length === 0) {
    return { status: "unmatched" };
  }

  return { status: "ambiguous" };
}

// Re-export flattenPageText that uses the real normalizer (resolves the stub in resolver)
export { flattenNorm as flattenAndNormalize };
