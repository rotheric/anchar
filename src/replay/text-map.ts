/**
 * Text map: maps normalized flattened-text offsets back to DOM Ranges.
 *
 * Strategy: walk all visible text nodes via TreeWalker, building an array of
 * (node, rawText, normStart, normEnd) segments. normStart/normEnd track where
 * each node's content falls in the overall normalized page text (same result as
 * flattenPageText would produce). To convert a normalized offset to a DOM
 * position, scan the raw text counting characters that survive normalization.
 */

import { normalize } from "../normalizer/index.js";

export interface TextSegment {
  node: Text;
  rawText: string;
  normStart: number; // inclusive index in normalized page text
  normEnd: number; // exclusive index
}

function nodeType(n: Node): number {
  return n.nodeType;
}

/**
 * Returns true if a text node is both structurally eligible (not inside
 * script/style/noscript) and visually rendered (not display:none / visibility:
 * hidden / collapse, not marked `hidden`). Fails open: when no window /
 * getComputedStyle is available (e.g. minimal test harness) we assume visible
 * so normal DOM tests do not regress.
 *
 * Codex F6: replay/capture were binding to invisible duplicate text because
 * only script/style/noscript were filtered.
 */
export function isTextNodeVisible(node: Text): boolean {
  const parent = node.parentElement;
  if (!parent) return false;

  const tag = parent.tagName.toLowerCase();
  if (tag === "script" || tag === "style" || tag === "noscript") return false;

  const doc = node.ownerDocument ?? (typeof document !== "undefined" ? document : null);
  const win =
    (doc?.defaultView as (Window & typeof globalThis) | null | undefined) ??
    (typeof window !== "undefined" ? window : null);
  const getCS = win?.getComputedStyle?.bind(win);

  for (let el: Element | null = parent; el !== null; el = el.parentElement) {
    if ((el as HTMLElement).hidden === true) return false;
    if (getCS) {
      try {
        const cs = getCS(el);
        if (cs.display === "none") return false;
        const v = cs.visibility;
        if (v === "hidden" || v === "collapse") return false;
      } catch {
        // getComputedStyle not implemented for this element — assume visible
      }
    }
  }
  return true;
}

/** Build the text map from all visible text nodes in the document body. */
export function buildTextMap(root: Document | Element = document): TextSegment[] {
  // Resolve to an Element root — if given a Document, use document.body
  const effectiveRoot: Element =
    nodeType(root) === 9 /* DOCUMENT_NODE */ ? (root as Document).body : (root as Element);
  const doc = effectiveRoot.ownerDocument ?? document;
  // Use SHOW_ALL with FILTER_ACCEPT for all — happy-dom has a bug where FILTER_SKIP
  // on element nodes prevents traversal into children. Check nodeType after nextNode().
  const walker = doc.createTreeWalker(effectiveRoot, NodeFilter.SHOW_ALL, {
    acceptNode: () => NodeFilter.FILTER_ACCEPT,
  });

  const nodes: Text[] = [];
  const rawTexts: string[] = [];
  let n: Node | null;
  while ((n = walker.nextNode())) {
    if (n.nodeType !== 3 /* TEXT_NODE */) continue;
    const t = n as Text;
    if (!isTextNodeVisible(t)) continue;
    const text = t.nodeValue ?? "";
    if (text.trim().length > 0) {
      nodes.push(t);
      rawTexts.push(text);
    }
  }

  const segments: TextSegment[] = [];
  let normCursor = 0;

  for (let i = 0; i < nodes.length; i++) {
    const raw = rawTexts[i];
    const segNorm = normalize(raw);
    const normStart = normCursor;
    const normEnd = normCursor + segNorm.length;
    segments.push({ node: nodes[i], rawText: raw, normStart, normEnd });
    normCursor = normEnd;
    // Space separator between segments (matches flattenPageText join(" "))
    if (i < nodes.length - 1 && segNorm.length > 0) normCursor += 1;
  }

  return segments;
}

/**
 * Build the canonical normalized page text for a text map.
 *
 * Single source of truth: the string is assembled from the SAME per-segment
 * normalization that defines each segment's [normStart, normEnd) span, so that
 *
 *     pageText.slice(seg.normStart, seg.normEnd) === normalize(seg.rawText)
 *
 * holds for every segment by construction. A resolver that searches this string
 * therefore produces offsets in the segments' own coordinate space, and
 * normRangeToDOM maps them back through the same segments with no possibility of
 * a coordinate-system mismatch.
 *
 * This replaces `flattenPageText(segments.map(s => s.rawText))`, which computed
 * the page string by a second, independent path — `normalize(join(" "))` — that
 * only *happened* to agree with the per-segment spans and could drift if the
 * normalization pipeline changed (e.g. NFC composition across a node boundary).
 * Separators (single spaces) live in the gaps between consecutive spans; we
 * reproduce them from normStart/normEnd so offsets line up exactly.
 */
export function pageTextFromSegments(segments: TextSegment[]): string {
  let out = "";
  let cursor = 0;
  for (const seg of segments) {
    while (cursor < seg.normStart) {
      out += " ";
      cursor++;
    }
    out += normalize(seg.rawText);
    cursor = seg.normEnd;
  }
  return out;
}

/**
 * Convert a normalized offset within a single segment's rawText to a raw character offset.
 * Scans raw text counting only characters that survive normalization.
 *
 * Counting must mirror `normalize()` exactly, otherwise boundaries drift:
 *   - punctuation / symbols contribute nothing,
 *   - a *leading* whitespace run is trimmed (contributes nothing) — counting it
 *     would shift every boundary in the segment one character toward the start,
 *   - an *interior* whitespace run collapses to a single space.
 * normStart/normEnd are derived from `normalize(raw)`, which trims; the inverse
 * here has to trim too or the two coordinate systems disagree by one.
 */
function normOffsetToRaw(rawText: string, normTarget: number): number {
  let normCount = 0;
  let seenContent = false;
  let lastWasSpace = false;
  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    if (/[^\p{L}\p{N}\s]/u.test(ch)) continue;
    if (/\s/u.test(ch)) {
      // Leading whitespace is trimmed by normalize(); only an interior run, on
      // its first character, emits a single collapsed space.
      if (seenContent && !lastWasSpace) {
        normCount++;
        lastWasSpace = true;
        if (normCount >= normTarget) return i + 1;
      }
      continue;
    }
    // A surviving alphanumeric character. A zero (or already-met) target lands
    // just before the next surviving character, skipping any leading whitespace.
    if (normCount >= normTarget) return i;
    seenContent = true;
    lastWasSpace = false;
    normCount++;
    if (normCount >= normTarget) return i + 1;
  }
  return rawText.length;
}

/**
 * Convert a (normOffset, normLength) pair to a DOM Range using the text map.
 * Returns null if the range cannot be built (out of bounds, no overlapping segments).
 */
export function normRangeToDOM(
  segments: TextSegment[],
  normOffset: number,
  normLength: number,
): Range | null {
  const normEnd = normOffset + normLength;

  const overlapping = segments.filter((s) => s.normEnd > normOffset && s.normStart < normEnd);
  if (overlapping.length === 0) return null;

  const first = overlapping[0];
  const last = overlapping[overlapping.length - 1];

  const startRaw = normOffsetToRaw(first.rawText, normOffset - first.normStart);
  const endRaw = normOffsetToRaw(last.rawText, normEnd - last.normStart);

  try {
    const doc = first.node.ownerDocument ?? document;
    const range = doc.createRange();
    range.setStart(first.node, Math.min(startRaw, first.node.length));
    range.setEnd(last.node, Math.min(endRaw, last.node.length));
    return range;
  } catch {
    return null;
  }
}

/**
 * Map a DOM Range's start/end boundary points to a [start, end) span of offsets
 * in the normalized page text described by `segments` — the forward inverse of
 * normRangeToDOM. Returns null when a boundary cannot be resolved to a mapped
 * text node (caller should fall back).
 *
 * Capture uses this to derive the selected text by slicing the SAME flattened
 * page text that replay searches. `window.getSelection().toString()` concatenates
 * adjacent inline text nodes with no separator, whereas `flattenPageText` joins
 * them with a single space; deriving the selected text from the flattened text
 * keeps capture and replay in agreement when a selection crosses an inline
 * boundary (e.g. a link whose text abuts the following text node).
 */
export function rangeToNormSpan(
  segments: TextSegment[],
  range: Range,
): { start: number; end: number } | null {
  const map = new Map<Node, TextSegment>();
  for (const s of segments) map.set(s.node, s);

  const start = boundaryToNorm(map, range.startContainer, range.startOffset, "start");
  const end = boundaryToNorm(map, range.endContainer, range.endOffset, "end");
  if (start === null || end === null || end < start) return null;
  return { start, end };
}

/**
 * Resolve a single Range boundary (container + offset) to a normalized page-text
 * offset. Text-node containers map directly; element-node containers (whose
 * offset is a child index, as produced by selectNodeContents) descend to the
 * nearest mapped text node on the appropriate side.
 */
function boundaryToNorm(
  map: Map<Node, TextSegment>,
  container: Node,
  offset: number,
  side: "start" | "end",
): number | null {
  if (container.nodeType === 3 /* TEXT_NODE */) {
    const seg = map.get(container);
    if (!seg) return null;
    const raw = (container as Text).data ?? "";
    return seg.normStart + normalize(raw.slice(0, offset)).length;
  }

  const children = container.childNodes;
  const fromStart = (): number | null => {
    for (let i = offset; i < children.length; i++) {
      const seg = firstMappedSeg(children[i], map);
      if (seg) return seg.normStart;
    }
    return null;
  };
  const fromEnd = (): number | null => {
    for (let i = Math.min(offset, children.length) - 1; i >= 0; i--) {
      const seg = lastMappedSeg(children[i], map);
      if (seg) return seg.normEnd;
    }
    return null;
  };
  // Prefer the boundary's natural side, then fall back to the other so a
  // boundary at the very start/end of an element still resolves.
  return side === "start" ? (fromStart() ?? fromEnd()) : (fromEnd() ?? fromStart());
}

function firstMappedSeg(node: Node, map: Map<Node, TextSegment>): TextSegment | null {
  if (node.nodeType === 3) return map.get(node) ?? null;
  const doc = node.ownerDocument ?? document;
  const walker = doc.createTreeWalker(node, NodeFilter.SHOW_ALL, {
    acceptNode: () => NodeFilter.FILTER_ACCEPT,
  });
  let n: Node | null = walker.currentNode;
  if (n.nodeType === 3) {
    const s = map.get(n);
    if (s) return s;
  }
  while ((n = walker.nextNode())) {
    if (n.nodeType !== 3) continue;
    const s = map.get(n);
    if (s) return s;
  }
  return null;
}

function lastMappedSeg(node: Node, map: Map<Node, TextSegment>): TextSegment | null {
  if (node.nodeType === 3) return map.get(node) ?? null;
  const doc = node.ownerDocument ?? document;
  const walker = doc.createTreeWalker(node, NodeFilter.SHOW_ALL, {
    acceptNode: () => NodeFilter.FILTER_ACCEPT,
  });
  let last: TextSegment | null = null;
  let n: Node | null = walker.currentNode;
  if (n.nodeType === 3) {
    const s = map.get(n);
    if (s) last = s;
  }
  while ((n = walker.nextNode())) {
    if (n.nodeType !== 3) continue;
    const s = map.get(n);
    if (s) last = s;
  }
  return last;
}
