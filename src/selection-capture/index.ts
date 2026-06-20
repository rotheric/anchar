import { normalize } from "../normalizer/index.js";
import type { SelectionItem } from "../shared/types.js";

/** Reads the current window selection text. Returns null if nothing is selected. */
export function readSelectionText(): string | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const text = sel.toString();
  return text.length > 0 ? text : null;
}

/** Clears the native browser text selection on the current page. */
export function clearSelection(): void {
  const sel = window.getSelection();
  if (sel) sel.removeAllRanges();
}

let _captureCounter = 0;

/**
 * Build a SelectionItem from raw selection text.
 * Uses the real normalize() pipeline (MOCK-02-001 resolved by story 03).
 * Returns null if the selection is empty or normalizes to empty.
 *
 * Prefix/suffix are optional because unit tests exercise this function without
 * a live DOM; at real capture time `captureSelectionWithContext` in
 * ./orchestrate.ts computes them from the live page via minimizeContext so that
 * repeated text on the page resolves uniquely at replay.
 */
export function buildSelectionItem(
  rawText: string,
  prefix: string = "",
  suffix: string = "",
  normalizedSelected?: string,
): SelectionItem | null {
  // When the caller has already derived the selected text from the flattened
  // page text (captureSelectionWithContext), trust it so capture and replay
  // agree across inline boundaries. Otherwise normalize the raw selection string.
  const normalized =
    normalizedSelected !== undefined && normalizedSelected.length > 0
      ? normalizedSelected
      : normalize(rawText);
  if (normalized.length === 0) return null;

  const order = _captureCounter++;
  return {
    id: generateId(),
    displayText: truncateDisplay(normalized, 80),
    selectedTextNormalized: normalized,
    prefixContextNormalized: prefix,
    suffixContextNormalized: suffix,
    captureOrder: order,
    userOrder: order,
    status: "ready",
  };
}

/** Reset the capture counter (for testing). */
export function resetCaptureCounter(): void {
  _captureCounter = 0;
}

function generateId(): string {
  // crypto.randomUUID is available in MV3 service workers and modern browsers
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback for test environments without crypto.randomUUID
  return `sel-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function truncateDisplay(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 1) + "…";
}
