/**
 * Property-based tests for resolveAnchor and minimizeContext using fast-check.
 */
import { describe, it } from "vitest";
import fc from "fast-check";
import { normalize } from "../../src/normalizer/index.js";
import { minimizeContext, resolveAnchor } from "../../src/resolver/index.js";

// Arbitrary: a word-like string (only alpha chars, no punctuation)
const word = fc.stringOf(fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h"), {
  minLength: 2,
  maxLength: 8,
});

// Arbitrary: a sentence of 3-6 words with spaces
const sentence = fc.array(word, { minLength: 3, maxLength: 6 }).map((words) => words.join(" "));

describe("property: resolveAnchor finds a match in text that contains the selection", () => {
  it("if selectedText is a substring of pageText, status is matched or ambiguous (never unmatched)", () => {
    fc.assert(
      fc.property(sentence, sentence, (pre, post) => {
        const sel = "targetword";
        const page = normalize(`${pre} ${sel} ${post}`);
        const normSel = normalize(sel);
        if (!page.includes(normSel)) return true; // pre/post may have swallowed it via normalization
        const result = resolveAnchor(page, normSel, "", "");
        return result.status === "matched" || result.status === "ambiguous";
      }),
    );
  });
});

describe("property: minimizeContext → resolveAnchor round-trip", () => {
  it("context produced by minimizeContext always finds a matched result", () => {
    fc.assert(
      fc.property(sentence, sentence, (pre, post) => {
        const rawSel = "targetword";
        const rawPage = `${pre} ${rawSel} ${post}`;
        const page = normalize(rawPage);
        const sel = normalize(rawSel);
        if (!page.includes(sel)) return true; // normalization edge case — skip
        const off = page.indexOf(sel);
        const { prefix, suffix } = minimizeContext(page, sel, off);
        const result = resolveAnchor(page, sel, prefix, suffix);
        return result.status === "matched";
      }),
    );
  });

  it("matched offset from resolveAnchor matches the correct text", () => {
    fc.assert(
      fc.property(sentence, sentence, (pre, post) => {
        const rawSel = "targetword";
        const rawPage = `${pre} ${rawSel} ${post}`;
        const page = normalize(rawPage);
        const sel = normalize(rawSel);
        if (!page.includes(sel)) return true;
        const off = page.indexOf(sel);
        const { prefix, suffix } = minimizeContext(page, sel, off);
        const result = resolveAnchor(page, sel, prefix, suffix);
        if (result.status !== "matched") return true; // ambiguous case — acceptable
        return page.slice(result.offset!, result.offset! + result.length!) === sel;
      }),
    );
  });
});

describe("property: resolveAnchor with non-existent text always returns unmatched", () => {
  it("text not in page → unmatched", () => {
    fc.assert(
      fc.property(sentence, (text) => {
        const page = normalize(text);
        // Use a search string guaranteed not to appear (uses unique character sequence)
        const absent = "zzzzzzzzz";
        if (page.includes(absent)) return true; // skip if somehow present
        const result = resolveAnchor(page, absent, "", "");
        return result.status === "unmatched";
      }),
    );
  });
});
