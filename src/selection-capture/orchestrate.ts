/**
 * Capture orchestration: builds a SelectionItem with real prefix/suffix context
 * by inspecting the live DOM around the user's selection.
 *
 * Context generation is what lets repeated-text pages (listings, tables, docs)
 * resolve correctly at replay. Without it the encoder serializes empty strings
 * and resolveAnchor falls back to ambiguity-skipping.
 */

import type { TextSegment } from "../replay/text-map.js";
import { buildTextMap, rangeToNormSpan, pageTextFromSegments } from "../replay/text-map.js";
import { normalize } from "../normalizer/index.js";
import { minimizeContext, findAllOffsets } from "../resolver/index.js";
import { MAX_CONTEXT_CHARS } from "../shared/config.js";
import { buildSelectionItem } from "./index.js";
import type { SelectionItem } from "../shared/types.js";

/**
 * Build a SelectionItem with prefix/suffix context derived from the live DOM.
 * Returns null if the selection normalizes to empty.
 *
 * The selected text is derived from the SAME canonical page text that replay
 * searches (pageTextFromSegments, via rangeToNormSpan), NOT from
 * `window.getSelection().toString()`. The browser's selection string glues
 * adjacent inline text nodes together with no separator, while the canonical page
 * text joins them with a single space — so a selection crossing an inline
 * boundary (e.g. a link whose text abuts the following text) would otherwise
 * store text that can never be found at replay. We fall back to the raw selection
 * string only when the range cannot be mapped.
 *
 * When the selected text still cannot be located in the canonical page text, the item
 * is returned with empty context; replay matches by plain text (when unique) or
 * is skipped.
 */
export function captureSelectionWithContext(
  range: Range,
  rawText: string,
  doc: Document = document,
): SelectionItem | null {
  const segments = buildTextMap(doc);
  // Single source of truth: capture derives the selected text from the SAME
  // canonical page string replay searches, built from these segments, so capture
  // and replay agree by construction.
  const pageText = pageTextFromSegments(segments);

  // Prefer the page-derived selected text so capture matches replay's view.
  let selectedNorm = "";
  let occurrenceOffset: number | null = null;

  const span = rangeToNormSpan(segments, range);
  if (span && span.end > span.start) {
    const sliced = pageText.slice(span.start, span.end);
    const leadingTrim = sliced.length - sliced.trimStart().length;
    selectedNorm = sliced.trim();
    occurrenceOffset = span.start + leadingTrim;
  }

  // Fallback: the raw selection string (single-text-node selections, or ranges
  // that cannot be mapped to the text map).
  if (selectedNorm.length === 0) {
    selectedNorm = normalize(rawText);
    occurrenceOffset = null;
  }
  if (selectedNorm.length === 0) return null;

  if (occurrenceOffset === null) {
    occurrenceOffset = findUserOccurrence(range, segments, pageText, selectedNorm);
  }

  let prefix = "";
  let suffix = "";
  if (occurrenceOffset !== null) {
    const ctx = minimizeContext(pageText, selectedNorm, occurrenceOffset, MAX_CONTEXT_CHARS);
    prefix = ctx.prefix;
    suffix = ctx.suffix;
  }

  return buildSelectionItem(rawText, prefix, suffix, selectedNorm);
}

/** Exported for unit tests; production callers should use captureSelectionWithContext. */
export function findUserOccurrence(
  range: Range,
  segments: TextSegment[],
  pageText: string,
  selectedNorm: string,
): number | null {
  const offsets = findAllOffsets(pageText, selectedNorm);
  if (offsets.length === 0) return null;
  if (offsets.length === 1) return offsets[0];

  const userNormPos = approximateRangeNormOffset(range, segments);
  if (userNormPos === null) return offsets[0];

  let best = offsets[0];
  let bestDist = Math.abs(best - userNormPos);
  for (const off of offsets) {
    const d = Math.abs(off - userNormPos);
    if (d < bestDist) {
      best = off;
      bestDist = d;
    }
  }
  return best;
}

function approximateRangeNormOffset(range: Range, segments: TextSegment[]): number | null {
  const container = range.startContainer;
  let targetNode: Text | null = null;
  let offsetInRaw = 0;

  if (container.nodeType === 3) {
    targetNode = container as Text;
    offsetInRaw = range.startOffset;
  } else if (container.firstChild && container.firstChild.nodeType === 3) {
    targetNode = container.firstChild as Text;
    offsetInRaw = 0;
  }

  if (!targetNode) return null;

  const seg = segments.find((s) => s.node === targetNode);
  if (!seg) return null;

  const rawPrefix = seg.rawText.slice(0, offsetInRaw);
  return seg.normStart + normalize(rawPrefix).length;
}
