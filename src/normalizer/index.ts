/**
 * Shared normalization pipeline. Identical rules applied at capture and replay.
 *
 * Pipeline order (must not be reordered):
 *   1. Unicode NFC normalization
 *   2. Remove all characters that are NOT Unicode letters, digits, or whitespace.
 *      Covers ASCII punct, Unicode P/S categories, modifier letters (e.g. U+02BC apostrophe).
 *      Effect: "don't" === "dont" === "don't" === "donʼt"
 *   3. Collapse whitespace runs to a single ASCII space
 *   4. Trim leading and trailing spaces
 *
 * This module is the single source of truth. Both capture and replay import from here.
 */

// Keep only Unicode letters, digits, whitespace; strip everything else (punct, symbols, modifiers)
const KEEP_ONLY_ALNUM_RE = /[^\p{L}\p{N}\s]/gu;

/**
 * Normalize text using the shared pipeline.
 * Idempotent: normalize(normalize(x)) === normalize(x) for all x.
 */
export function normalize(text: string): string {
  return text.normalize("NFC").replace(KEEP_ONLY_ALNUM_RE, "").replace(/\s+/g, " ").trim();
}

/**
 * Flatten DOM text-node strings into a single normalized page text.
 * Joins with a space separator so adjacent text nodes do not concatenate without whitespace.
 */
export function flattenPageText(domTextNodes: string[]): string {
  return normalize(domTextNodes.join(" "));
}
