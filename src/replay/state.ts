import type { ReplayItem, SelectionItem } from "../shared/types.js";
import { resolveAnchor } from "../resolver/index.js";

/**
 * Each active slide is shown in two phases the user steps through in turn:
 *   - "spotlight": the highlight is shown AND the rest of the page is blurred
 *     to focus attention on the passage.
 *   - "reveal":    the same highlight stays visible but the blur is removed,
 *     so the audience can read the passage back in its surrounding context
 *     before moving on.
 * The phase is only meaningful on active slides; on the intro/outro neutral
 * slides it carries no effect (the page is untouched regardless).
 */
export type SlidePhase = "spotlight" | "reveal";

/**
 * Presentation model:
 *   currentIndex = -1                → "intro" / neutral slide (no highlight, no blur)
 *   currentIndex ∈ [0, matched.length - 1] → one of the matched highlights is active
 *   currentIndex = matched.length    → "outro" / neutral slide (no highlight, no blur)
 *
 * Each active slide is visited in two phases — first "spotlight" (highlight +
 * blur), then "reveal" (highlight, no blur). So Next steps through:
 *
 *   intro → (0,spotlight) → (0,reveal) → (1,spotlight) → (1,reveal) → … → outro
 *
 * On initial load we start at the intro so the page is untouched until the
 * user advances into the first highlight. Going past the last highlight's
 * reveal lands on the outro where the page returns to normal.
 */
export interface ReplayState {
  readonly matchedItems: readonly ReplayItem[];
  readonly currentIndex: number;
  readonly totalDecoded: number;
  readonly status: ReplayStatus;
  /** Phase of the current active slide; ignored on neutral slides. */
  readonly phase: SlidePhase;
}

export type ReplayStatus =
  | { type: "idle" }
  | { type: "detected" }
  | { type: "zero_match" }
  | { type: "active"; matched: number; total: number }
  | { type: "decode_error" };

/**
 * Build a ReplayState by resolving decoded SelectionItems against normalized page text.
 * Only matched items enter the replay sequence; unmatched are silently skipped.
 */
export function buildReplayState(decoded: SelectionItem[], pageText: string): ReplayState {
  const matched: ReplayItem[] = [];

  for (let i = 0; i < decoded.length; i++) {
    const item = decoded[i];
    const result = resolveAnchor(
      pageText,
      item.selectedTextNormalized,
      item.prefixContextNormalized,
      item.suffixContextNormalized,
    );
    if (result.status === "matched" && result.offset !== undefined && result.length !== undefined) {
      matched.push({
        sourceSelectionId: item.id,
        order: matched.length,
        resolved: true,
        offset: result.offset,
        length: result.length,
        resolutionStatus: "matched",
      });
    }
  }

  const status: ReplayStatus =
    matched.length === 0
      ? { type: "zero_match" }
      : { type: "active", matched: matched.length, total: decoded.length };

  return {
    matchedItems: matched,
    // Always start on the intro slide (no highlight, page untouched) when we
    // have matches. Users step forward into the first highlight with Next.
    currentIndex: -1,
    totalDecoded: decoded.length,
    status,
    phase: "spotlight",
  };
}

/**
 * Navigate forward through the presentation. Within an active slide, Next
 * first steps "spotlight" → "reveal" (same highlight, blur removed), then
 * advances to the next highlight's "spotlight" phase. Steps
 * intro → (0,spotlight) → (0,reveal) → (1,spotlight) → … → outro, and stops
 * at outro (currentIndex === matched.length).
 */
export function navigateNext(state: ReplayState, spotlightEnabled = true): ReplayState {
  const n = state.matchedItems.length;
  if (n === 0) return state;
  const i = state.currentIndex;
  if (i >= n) return state; // already at outro — clamp
  if (i < 0) return { ...state, currentIndex: 0, phase: "spotlight" }; // intro → first spotlight
  // With the spotlight on, each slide is visited twice (spotlight → reveal). With
  // it off there is no reveal phase, so Next steps straight to the next highlight.
  if (spotlightEnabled && state.phase === "spotlight")
    return { ...state, currentIndex: i, phase: "reveal" };
  // reveal → next highlight's spotlight (or outro when i is the last highlight)
  return { ...state, currentIndex: i + 1, phase: "spotlight" };
}

/**
 * Navigate backward — the exact reverse of Next. Within an active slide, Prev
 * first steps "reveal" → "spotlight" (re-applying the blur), then retreats to
 * the previous highlight's "reveal" phase. Steps
 * outro → (last,reveal) → (last,spotlight) → … → (0,spotlight) → intro, and
 * stops at intro (currentIndex === -1).
 */
export function navigatePrev(state: ReplayState, spotlightEnabled = true): ReplayState {
  const n = state.matchedItems.length;
  if (n === 0) return state;
  const i = state.currentIndex;
  if (i <= -1) return state; // already at intro — clamp
  if (i >= n) return { ...state, currentIndex: n - 1, phase: "reveal" }; // outro → last reveal
  // Mirror of navigateNext: the reveal → spotlight back-step only exists when the
  // spotlight is on; otherwise Prev steps straight to the previous highlight.
  if (spotlightEnabled && state.phase === "reveal")
    return { ...state, currentIndex: i, phase: "spotlight" };
  // spotlight → previous highlight's reveal (or intro when i is the first highlight)
  if (i === 0) return { ...state, currentIndex: -1, phase: "spotlight" };
  return { ...state, currentIndex: i - 1, phase: "reveal" };
}

/** True at intro (or when there are no matches). */
export function isPrevDisabled(state: ReplayState): boolean {
  return state.currentIndex <= -1 || state.matchedItems.length === 0;
}

/** True at outro (or when there are no matches). */
export function isNextDisabled(state: ReplayState): boolean {
  return state.currentIndex >= state.matchedItems.length || state.matchedItems.length === 0;
}

/** True when the current position is a neutral slide (intro or outro). */
export function isNeutralSlide(state: ReplayState): boolean {
  return state.currentIndex < 0 || state.currentIndex >= state.matchedItems.length;
}

/**
 * True when the spotlight blur should be applied: an active slide in its
 * "spotlight" phase. The "reveal" phase keeps the highlight but drops the blur.
 */
export function isSpotlightActive(state: ReplayState, spotlightEnabled = true): boolean {
  return spotlightEnabled && !isNeutralSlide(state) && state.phase === "spotlight";
}
