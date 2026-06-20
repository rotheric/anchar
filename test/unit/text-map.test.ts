import { describe, it, expect } from "vitest";
import { buildTextMap, normRangeToDOM, pageTextFromSegments } from "../../src/replay/text-map.js";
import { flattenPageText, normalize } from "../../src/normalizer/index.js";
import { resolveAnchor } from "../../src/resolver/index.js";

/**
 * Single source of truth: the canonical page text must agree with each segment's
 * declared span by construction, so resolver offsets and the DOM mapping share
 * one coordinate system. This is the structural guarantee that retires the whole
 * "two page strings that only happen to agree" bug class.
 */
describe("pageTextFromSegments coordinate invariant", () => {
  it.each([
    `<p>plain paragraph of text</p>`,
    `<h1>\n        indented heading text\n      </h1>`,
    `<p><span>inline</span> <span>spans</span> <a href="#">link</a> tail</p>`,
    `<p>punct, em — dash; and "quotes" inside</p>`,
    `<p><span>Ona</span>⁠<span class="x">(opens in a new window)</span> after</p>`,
    `<div><p>first block</p><blockquote>second block crossing boundaries</blockquote></div>`,
  ])("slice(normStart,normEnd) === normalize(rawText) for %#", (html) => {
    document.body.innerHTML = html;
    const segments = buildTextMap(document);
    const pageText = pageTextFromSegments(segments);
    for (const seg of segments) {
      expect(pageText.slice(seg.normStart, seg.normEnd)).toBe(normalize(seg.rawText));
    }
  });
});

/**
 * Regression: real HTML text nodes carry indentation whitespace (e.g.
 * "\n        Codex began..."). normalize() trims that leading run, so the
 * normalized-offset → raw-offset inverse must NOT count it. Counting it shifted
 * every highlight one character toward the segment start: the mark began on the
 * leading whitespace and dropped the passage's final character.
 */
describe("normRangeToDOM offset mapping with indented nodes", () => {
  function setup() {
    document.body.innerHTML = `
      <h1>
        Secure cloud execution and orchestration technology
      </h1>
      <p>
        Codex began as a tool for software developers and now helps a wider range
        of people do complex work from an initial request through to a finished result
      </p>
      <p>
        its most valuable work is unfolding over hours or days rather than minutes
      </p>
    `;
    const segments = buildTextMap(document);
    const pageText = flattenPageText(segments.map((s) => s.rawText));
    return { segments, pageText };
  }

  function highlightedText(passage: string): string | null {
    const { segments, pageText } = setup();
    const res = resolveAnchor(pageText, normalize(passage), "", "");
    if (res.status !== "matched") return null;
    const range = normRangeToDOM(segments, res.offset, res.length);
    return range ? normalize(range.toString()) : null;
  }

  it.each([
    "Secure cloud execution and orchestration technology",
    "its most valuable work is unfolding over hours or days rather than minutes",
    "tool for software developers",
    "from an initial request",
    "minutes",
    "Secure",
  ])("maps %j to exactly that text, with no shift", (passage) => {
    expect(highlightedText(passage)).toBe(normalize(passage));
  });

  it("keeps the passage's final character", () => {
    // The off-by-one used to drop the trailing 'y' / 's'.
    expect(highlightedText("technology")).toBe("technology");
  });
});
