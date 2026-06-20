/**
 * Property-based tests for the normalization pipeline using fast-check.
 * FIXTURE-03-001: arbitraries for punctuation variants, whitespace, Unicode edge cases.
 */
import { describe, it } from "vitest";
import fc from "fast-check";
import { normalize } from "../../src/normalizer/index.js";

// Arbitrary: text with random ASCII punctuation inserted
const textWithPunct = fc.stringOf(
  fc.oneof(
    fc.constantFrom("a", "b", "c", "d", "e", "f", "g", " "),
    fc.constantFrom("!", ".", ",", "'", '"', "-", "?", ";", ":", "(", ")"),
  ),
  { minLength: 0, maxLength: 50 },
);

// Arbitrary: text with Unicode punctuation variants
const textWithUnicodePunct = fc.stringOf(
  fc.oneof(fc.constantFrom("a", "b", "c", " "), fc.constantFrom("’", "‘", "“", "”", "—", "–")),
  { minLength: 0, maxLength: 40 },
);

// Arbitrary: text with mixed whitespace
const textWithWhitespace = fc.stringOf(
  fc.oneof(fc.constantFrom("a", "b", "c", "d"), fc.constantFrom(" ", "\t", "\n", "\r")),
  { minLength: 0, maxLength: 40 },
);

describe("property: normalize is idempotent", () => {
  it("normalize(normalize(x)) === normalize(x) for ascii+punct strings", () => {
    fc.assert(
      fc.property(textWithPunct, (text) => {
        const once = normalize(text);
        const twice = normalize(once);
        return once === twice;
      }),
    );
  });

  it("normalize(normalize(x)) === normalize(x) for unicode punct strings", () => {
    fc.assert(
      fc.property(textWithUnicodePunct, (text) => {
        const once = normalize(text);
        const twice = normalize(once);
        return once === twice;
      }),
    );
  });

  it("normalize(normalize(x)) === normalize(x) for whitespace strings", () => {
    fc.assert(
      fc.property(textWithWhitespace, (text) => {
        const once = normalize(text);
        const twice = normalize(once);
        return once === twice;
      }),
    );
  });
});

describe("property: normalize output has no leading/trailing spaces", () => {
  it("result never starts or ends with a space (unless empty)", () => {
    fc.assert(
      fc.property(textWithWhitespace, (text) => {
        const result = normalize(text);
        if (result.length === 0) return true;
        return !result.startsWith(" ") && !result.endsWith(" ");
      }),
    );
  });
});

describe("property: normalize output has no double spaces", () => {
  it("result never contains two consecutive spaces", () => {
    fc.assert(
      fc.property(textWithWhitespace, (text) => {
        const result = normalize(text);
        return !result.includes("  ");
      }),
    );
  });
});

describe("property: normalize output has no ASCII punctuation", () => {
  it("result contains no ASCII punctuation chars", () => {
    const asciiPunct = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;
    fc.assert(
      fc.property(textWithPunct, (text) => {
        const result = normalize(text);
        return !asciiPunct.test(result);
      }),
    );
  });
});

describe("property: punctuation variants produce equal normalized forms (AC-021)", () => {
  it("straight apostrophe variants all map to same result", () => {
    // ASCII apostrophe (U+0027), right single quotation mark (U+2019), left single (U+2018)
    // all normalize to the same string. U+02BC (modifier letter) is a Unicode letter — excluded.
    const forms = ["don’t", "don’t", "don‘t"];
    const normalized = forms.map(normalize);
    const first = normalized[0];
    fc.assert(fc.property(fc.constantFrom(...forms), (form) => normalize(form) === first));
  });

  it("hyphen vs em-dash vs en-dash all removed from same context", () => {
    const forms = ["well-known", "well—known", "well–known"];
    const normalized = forms.map(normalize);
    const first = normalized[0];
    fc.assert(fc.property(fc.constantFrom(...forms), (form) => normalize(form) === first));
  });
});

describe("property: whitespace variants produce equal normalized forms (AC-022)", () => {
  it("space, tab, newline all collapse to single space between words", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(" ", "\t", "\n", "\r", "  ", "\t\t", "\n\n"),
        (ws) => normalize(`foo${ws}bar`) === "foo bar",
      ),
    );
  });
});
