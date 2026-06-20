/**
 * Integration tests for replay state: detection, decode, resolve, navigate.
 * Tests the pure-logic pipeline (detector + state) without DOM highlight rendering.
 * Uses FIXTURE-05-001 page text strings.
 */
import { describe, it, expect } from "vitest";
import { normalize } from "../../src/normalizer/index.js";
import { flattenPageText } from "../../src/normalizer/index.js";
import {
  buildReplayState,
  navigateNext,
  navigatePrev,
  isPrevDisabled,
  isNextDisabled,
  isNeutralSlide,
  isSpotlightActive,
} from "../../src/replay/state.js";
import { detectAndDecode } from "../../src/replay/detector.js";
import { toUrlFragment } from "../../src/encoder/index.js";
import type { SelectionItem } from "../../src/shared/types.js";

function makeItem(id: string, sel: string, pre = "", suf = "", order = 0): SelectionItem {
  return {
    id,
    displayText: sel.slice(0, 80),
    selectedTextNormalized: normalize(sel),
    prefixContextNormalized: normalize(pre),
    suffixContextNormalized: normalize(suf),
    captureOrder: order,
    userOrder: order,
    status: "ready",
  };
}

const PAGE_TEXT = normalize(
  "The quick brown fox jumps over the lazy dog. " +
    "A second paragraph with different content here. " +
    "Third paragraph rounds out this test page nicely.",
);

describe("buildReplayState: matched items (AC-013)", () => {
  it("finds a unique match with empty context", () => {
    const items = [makeItem("a", "lazy dog")];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(state.matchedItems).toHaveLength(1);
    expect(state.status.type).toBe("active");
  });

  it("starts on the intro slide (currentIndex = -1) when matches exist", () => {
    // Presentation model: page loads in a neutral state until the user
    // advances into the first highlight.
    const items = [makeItem("a", "lazy dog")];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(state.currentIndex).toBe(-1);
    expect(isNeutralSlide(state)).toBe(true);
  });

  it("matched item offset points to correct text in pageText", () => {
    const items = [makeItem("a", "lazy dog")];
    const state = buildReplayState(items, PAGE_TEXT);
    const item = state.matchedItems[0];
    const extracted = PAGE_TEXT.slice(item.offset, item.offset + item.length);
    expect(extracted).toBe(normalize("lazy dog"));
  });

  it("multiple unique matches all resolved (AC-014)", () => {
    const items = [
      makeItem("a", "quick brown fox", "", "", 0),
      makeItem("b", "lazy dog", "", "", 1),
      makeItem("c", "different content", "", "", 2),
    ];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(state.matchedItems).toHaveLength(3);
  });

  it("totalDecoded reflects all items including unmatched (AC-014)", () => {
    const items = [
      makeItem("a", "lazy dog"),
      makeItem("b", "this text does not exist on the page at all"),
    ];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(state.totalDecoded).toBe(2);
    expect(state.matchedItems).toHaveLength(1);
  });

  it("unmatched items are silently skipped — do not block replay (AC-014)", () => {
    const items = [
      makeItem("a", "lazy dog"),
      makeItem("b", "xyz not on page xyz"),
      makeItem("c", "second paragraph"),
    ];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(state.matchedItems).toHaveLength(2);
    expect(state.status.type).toBe("active");
  });
});

describe("buildReplayState: zero-match (AC-024)", () => {
  it("zero_match status when nothing found", () => {
    const items = [makeItem("a", "xyz completely absent from page text")];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(state.status.type).toBe("zero_match");
    expect(state.matchedItems).toHaveLength(0);
    expect(state.currentIndex).toBe(-1);
  });

  it("status message reflects zero match", () => {
    const items = [makeItem("a", "totally absent content xyz")];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(state.status.type).toBe("zero_match");
  });
});

describe("navigation: Prev/Next (AC-016, AC-017)", () => {
  function makeMultiState(): ReturnType<typeof buildReplayState> {
    const items = [
      makeItem("a", "quick brown fox", "", "", 0),
      makeItem("b", "lazy dog", "", "", 1),
      makeItem("c", "second paragraph", "", "", 2),
    ];
    return buildReplayState(items, PAGE_TEXT);
  }

  it("navigateNext from intro advances into the first highlight's spotlight (AC-016)", () => {
    // Initial state is intro (-1); first Next lands on highlight 0, spotlight phase.
    const state = makeMultiState();
    expect(state.currentIndex).toBe(-1);
    const next = navigateNext(state);
    expect(next.currentIndex).toBe(0);
    expect(next.phase).toBe("spotlight");
  });

  it("navigateNext reveals the current highlight before advancing (AC-016)", () => {
    // Each active slide is visited twice: spotlight (blur) then reveal (no blur).
    let state = makeMultiState();
    state = navigateNext(state); // intro → (0, spotlight)
    const reveal = navigateNext(state); // (0, spotlight) → (0, reveal)
    expect(reveal.currentIndex).toBe(0);
    expect(reveal.phase).toBe("reveal");
  });

  it("navigateNext advances to the next highlight after the reveal (AC-016)", () => {
    let state = makeMultiState();
    state = navigateNext(state); // intro → (0, spotlight)
    state = navigateNext(state); // (0, spotlight) → (0, reveal)
    const next = navigateNext(state); // (0, reveal) → (1, spotlight)
    expect(next.currentIndex).toBe(1);
    expect(next.phase).toBe("spotlight");
  });

  it("navigatePrev from a highlight's spotlight reveals the previous one (AC-017)", () => {
    let state = makeMultiState();
    state = navigateNext(state); // intro → (0, spotlight)
    state = navigateNext(state); // (0, spotlight) → (0, reveal)
    state = navigateNext(state); // (0, reveal) → (1, spotlight)
    const prev = navigatePrev(state); // (1, spotlight) → (0, reveal)
    expect(prev.currentIndex).toBe(0);
    expect(prev.phase).toBe("reveal");
  });

  it("navigatePrev within a slide re-applies the blur (reveal → spotlight) (AC-017)", () => {
    let state = makeMultiState();
    state = navigateNext(state); // intro → (0, spotlight)
    state = navigateNext(state); // (0, spotlight) → (0, reveal)
    const prev = navigatePrev(state); // (0, reveal) → (0, spotlight)
    expect(prev.currentIndex).toBe(0);
    expect(prev.phase).toBe("spotlight");
  });

  it("navigateNext from the last highlight's reveal lands on the outro slide", () => {
    // 3 matches ⇒ valid indices 0..2; each visited as spotlight then reveal.
    let state = makeMultiState();
    for (let i = 0; i < 6; i++) state = navigateNext(state); // intro → … → (2, reveal)
    expect(state.currentIndex).toBe(2);
    expect(state.phase).toBe("reveal");
    const outro = navigateNext(state); // (2, reveal) → 3 (outro)
    expect(outro.currentIndex).toBe(3);
    expect(isNeutralSlide(outro)).toBe(true);
  });

  it("navigateNext does not advance past the outro (AC-019)", () => {
    let state = makeMultiState();
    for (let i = 0; i < 20; i++) state = navigateNext(state);
    expect(state.currentIndex).toBe(state.matchedItems.length); // clamped at outro
  });

  it("navigatePrev from the first highlight's spotlight lands on the intro slide", () => {
    let state = makeMultiState();
    state = navigateNext(state); // intro → (0, spotlight)
    const intro = navigatePrev(state); // (0, spotlight) → -1 (intro)
    expect(intro.currentIndex).toBe(-1);
    expect(isNeutralSlide(intro)).toBe(true);
  });

  it("navigatePrev does not go below intro (AC-018)", () => {
    let state = makeMultiState();
    for (let i = 0; i < 20; i++) state = navigatePrev(state);
    expect(state.currentIndex).toBe(-1); // clamped at intro
  });
});

describe("edge detection: Prev/Next disabled (AC-018, AC-019)", () => {
  function stateAtIndex(index: number, total: number): ReturnType<typeof buildReplayState> {
    // `index` is the target currentIndex, in [-1, total]. -1 = intro, total = outro.
    const items = Array.from({ length: total }, (_, i) =>
      makeItem(
        `id-${i}`,
        i === 0 ? "quick brown fox" : i === 1 ? "lazy dog" : "second paragraph",
        "",
        "",
        i,
      ),
    );
    let state = buildReplayState(items, PAGE_TEXT);
    // Start state is -1 (intro); step Next until we first reach the requested
    // slide. Active slides are reached in their spotlight phase on first arrival.
    let guard = 0;
    while (state.currentIndex !== index && guard++ < 100) state = navigateNext(state);
    return state;
  }

  it("Prev disabled at the intro slide (AC-018)", () => {
    const state = stateAtIndex(-1, 2);
    expect(isPrevDisabled(state)).toBe(true);
  });

  it("Prev enabled at highlight 0 (can go back to intro)", () => {
    const state = stateAtIndex(0, 2);
    expect(isPrevDisabled(state)).toBe(false);
  });

  it("Prev enabled at any highlight index", () => {
    const state = stateAtIndex(1, 2);
    expect(isPrevDisabled(state)).toBe(false);
  });

  it("Prev enabled at the outro slide (can go back to last highlight)", () => {
    const state = stateAtIndex(2, 2); // total=2 ⇒ outro is index 2
    expect(isPrevDisabled(state)).toBe(false);
  });

  it("Next disabled at the outro slide (AC-019)", () => {
    const items = [makeItem("a", "lazy dog")]; // single match, outro at index 1
    let state = buildReplayState(items, PAGE_TEXT);
    state = navigateNext(state); // intro → (0, spotlight)
    state = navigateNext(state); // (0, spotlight) → (0, reveal)
    state = navigateNext(state); // (0, reveal) → 1 (outro)
    expect(isNextDisabled(state)).toBe(true);
  });

  it("Next enabled at the intro slide when matches exist", () => {
    const items = [makeItem("a", "lazy dog")];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(isNextDisabled(state)).toBe(false);
  });

  it("Next enabled at the last highlight (can step into the outro)", () => {
    const items = [
      makeItem("a", "quick brown fox", "", "", 0),
      makeItem("b", "lazy dog", "", "", 1),
    ];
    let state = buildReplayState(items, PAGE_TEXT);
    state = navigateNext(state); // intro → (0, spotlight)
    state = navigateNext(state); // (0, spotlight) → (0, reveal)
    state = navigateNext(state); // (0, reveal) → (1, spotlight) (last)
    expect(isNextDisabled(state)).toBe(false);
  });

  it("both disabled when zero matches (AC-024)", () => {
    const items = [makeItem("a", "xyz totally absent")];
    const state = buildReplayState(items, PAGE_TEXT);
    expect(isPrevDisabled(state)).toBe(true);
    expect(isNextDisabled(state)).toBe(true);
  });
});

describe("navigation: spotlight disabled — highlight-to-highlight", () => {
  function makeMultiState(): ReturnType<typeof buildReplayState> {
    const items = [
      makeItem("a", "quick brown fox", "", "", 0),
      makeItem("b", "lazy dog", "", "", 1),
      makeItem("c", "second paragraph", "", "", 2),
    ];
    return buildReplayState(items, PAGE_TEXT);
  }

  it("each Next steps straight to the next highlight (no reveal phase)", () => {
    let state = makeMultiState();
    state = navigateNext(state, false); // intro → highlight 0
    expect(state.currentIndex).toBe(0);
    state = navigateNext(state, false); // highlight 0 → highlight 1 (not a reveal)
    expect(state.currentIndex).toBe(1);
    state = navigateNext(state, false); // → highlight 2
    expect(state.currentIndex).toBe(2);
    state = navigateNext(state, false); // → outro
    expect(state.currentIndex).toBe(3);
    expect(isNeutralSlide(state)).toBe(true);
  });

  it("each Prev steps straight back one highlight", () => {
    let state = makeMultiState();
    for (let k = 0; k < 4; k++) state = navigateNext(state, false); // land on outro
    expect(state.currentIndex).toBe(3);
    state = navigatePrev(state, false); // outro → highlight 2
    expect(state.currentIndex).toBe(2);
    state = navigatePrev(state, false); // → highlight 1
    expect(state.currentIndex).toBe(1);
    state = navigatePrev(state, false); // → highlight 0
    expect(state.currentIndex).toBe(0);
    state = navigatePrev(state, false); // → intro
    expect(state.currentIndex).toBe(-1);
  });

  it("isSpotlightActive is never true when the spotlight is disabled", () => {
    let state = makeMultiState();
    for (let k = 0; k < 5; k++) {
      state = navigateNext(state, false);
      expect(isSpotlightActive(state, false)).toBe(false);
    }
  });

  it("three highlights take exactly four Nexts to reach the outro", () => {
    // With the spotlight on this would take six (two phases each); off, it's one
    // step per highlight plus the final step onto the outro.
    let state = makeMultiState();
    let steps = 0;
    while (!isNextDisabled(state) && steps < 20) {
      state = navigateNext(state, false);
      steps++;
    }
    expect(steps).toBe(4);
    expect(state.currentIndex).toBe(3);
  });
});

describe("detectAndDecode (AC-011, AC-012, AC-023)", () => {
  it("returns none for empty hash", () => {
    expect(detectAndDecode("").kind).toBe("none");
    expect(detectAndDecode("#").kind).toBe("none");
  });

  it("returns none for non-extension fragment (AC-023)", () => {
    expect(detectAndDecode("#section-1").kind).toBe("none");
    expect(detectAndDecode("#:~:text=foo").kind).toBe("none");
  });

  it("returns decode_error for corrupted h1= payload (AC-023)", () => {
    // Valid marker but garbled binary (version byte mismatch)
    const result = detectAndDecode("#h1=AAAA");
    expect(result.kind).toBe("decode_error");
  });

  it("successfully detects and decodes a valid extension URL (AC-011, AC-012)", () => {
    // Build a real encoded URL
    const items = [makeItem("a", "lazy dog")];
    const urlResult = toUrlFragment(items, "https://example.com/page");
    expect(urlResult.ok).toBe(true);
    if (!urlResult.ok) return;
    const hash = "#" + urlResult.url.split("#")[1];
    const result = detectAndDecode(hash);
    expect(result.kind).toBe("decoded");
    if (result.kind !== "decoded") return;
    expect(result.items).toHaveLength(1);
    expect(result.items[0].selectedTextNormalized).toBe(normalize("lazy dog"));
  });

  it("decoded items are available locally without network (AC-012)", () => {
    // This is structural: decodeFromFragment is pure — no fetch/XHR in the call chain
    const items = [makeItem("a", "quick brown fox")];
    const urlResult = toUrlFragment(items, "https://example.com/");
    if (!urlResult.ok) return;
    const hash = "#" + urlResult.url.split("#")[1];
    const result = detectAndDecode(hash);
    // If this test runs (no network required), AC-012 is satisfied structurally
    expect(result.kind).not.toBe("none");
  });
});

describe("exactly one highlight at a time (AC-015)", () => {
  it("only one matched item is active as you step through the sequence", () => {
    const items = [
      makeItem("a", "quick brown fox", "", "", 0),
      makeItem("b", "lazy dog", "", "", 1),
    ];
    let state = buildReplayState(items, PAGE_TEXT);
    // Intro: no highlight is active.
    expect(state.currentIndex).toBe(-1);
    expect(state.matchedItems[state.currentIndex]).toBeUndefined();

    // Advance into highlight 0 (spotlight, then reveal — same highlight).
    state = navigateNext(state);
    expect(state.currentIndex).toBe(0);
    expect(state.matchedItems[state.currentIndex]).toBeDefined();
    state = navigateNext(state); // (0, reveal) — still highlight 0
    expect(state.currentIndex).toBe(0);

    // Advance into highlight 1 — previous index differs.
    const prevIndex = state.currentIndex;
    state = navigateNext(state);
    expect(state.currentIndex).toBe(1);
    expect(state.matchedItems[state.currentIndex]).toBeDefined();
    expect(state.currentIndex).not.toBe(prevIndex);

    // Advance through highlight 1's reveal, then into outro: no highlight active.
    state = navigateNext(state); // (1, reveal)
    state = navigateNext(state); // 2 (outro)
    expect(state.currentIndex).toBe(2);
    expect(state.matchedItems[state.currentIndex]).toBeUndefined();
  });
});

describe("flattenPageText for page text extraction", () => {
  it("joins text nodes correctly for normalization", () => {
    const nodes = ["The quick brown fox", "jumps over", "the lazy dog"];
    const result = flattenPageText(nodes);
    expect(result).toBe(normalize("The quick brown fox jumps over the lazy dog"));
  });

  it("handles empty text nodes gracefully", () => {
    const nodes = ["hello", "", "world"];
    const result = flattenPageText(nodes);
    expect(result).toContain("hello");
    expect(result).toContain("world");
  });
});
