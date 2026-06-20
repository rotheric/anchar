import { describe, it, expect } from "vitest";
import { resolveItemToRange } from "../../src/content-script/index.js";
import { buildReplayState } from "../../src/replay/state.js";
import { buildTextMap, normRangeToDOM } from "../../src/replay/text-map.js";
import { flattenPageText, normalize } from "../../src/normalizer/index.js";
import type { SelectionItem } from "../../src/shared/types.js";

/**
 * Regression: detection and render happen at different moments. On dynamic pages
 * the DOM text *before* a passage can change in between (React hydration,
 * scroll-reveal animations, lazily-rendered sections), so an offset computed at
 * detection points at shifted text when reused at render. renderReplayState must
 * re-resolve against the current DOM. This test mutates the page between the two
 * phases and asserts the stale offset shifts while re-resolution stays exact.
 */
describe("render re-resolves against the live DOM", () => {
  const PASSAGE = "secure cloud execution and orchestration technology";

  function item(): SelectionItem {
    return {
      id: "sel-1",
      displayText: PASSAGE,
      selectedTextNormalized: normalize(PASSAGE),
      prefixContextNormalized: "",
      suffixContextNormalized: "",
      captureOrder: 0,
      userOrder: 0,
      status: "ready",
    };
  }

  it("stays exact when text is inserted before the passage after detection", () => {
    // Detection-time DOM.
    document.body.innerHTML = `<p><span>Today we will acquire Ona, bringing its ${PASSAGE} into Codex.</span></p>`;
    const detectSegments = buildTextMap(document);
    const detectPageText = flattenPageText(detectSegments.map((s) => s.rawText));
    const decoded = [item()];
    const state = buildReplayState(decoded, detectPageText);
    expect(state.matchedItems).toHaveLength(1);
    const matched = state.matchedItems[0];

    // The page mutates AFTER detection: a paragraph of text is inserted before
    // the passage (simulating hydration / lazily-revealed content).
    document.body.insertAdjacentHTML(
      "afterbegin",
      `<p><span>An earlier inserted paragraph that did not exist at detection time.</span></p>`,
    );
    const renderSegments = buildTextMap(document);

    // Stale path (the old behavior): reuse the detection-time offset — shifts.
    const stale = normRangeToDOM(renderSegments, matched.offset, matched.length);
    expect(normalize(stale?.toString() ?? "")).not.toBe(normalize(PASSAGE));

    // New path: re-resolve against the current DOM — exact.
    const fresh = resolveItemToRange(matched, renderSegments, decoded);
    expect(normalize(fresh?.toString() ?? "")).toBe(normalize(PASSAGE));
  });

  it("stays exact when text before the passage is removed after detection", () => {
    document.body.innerHTML =
      `<p><span>Placeholder loading text shown before hydration completes.</span></p>` +
      `<p><span>Body sentence, bringing its ${PASSAGE} into Codex.</span></p>`;
    const detectSegments = buildTextMap(document);
    const detectPageText = flattenPageText(detectSegments.map((s) => s.rawText));
    const decoded = [item()];
    const matched = buildReplayState(decoded, detectPageText).matchedItems[0];

    // Remove the placeholder paragraph after detection.
    document.body.querySelector("p")?.remove();
    const renderSegments = buildTextMap(document);

    const fresh = resolveItemToRange(matched, renderSegments, decoded);
    expect(normalize(fresh?.toString() ?? "")).toBe(normalize(PASSAGE));
  });
});
