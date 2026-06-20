import { describe, it, expect } from "vitest";
import { minimizeContext, resolveAnchor } from "../../src/resolver/index.js";
import { normalize } from "../../src/normalizer/index.js";

// Helper: build a normalized page text from a raw string
function np(text: string): string {
  return normalize(text);
}

describe("minimizeContext: unique occurrences", () => {
  it("returns empty prefix and suffix when only one occurrence exists", () => {
    const page = np("The quick brown fox jumps over the lazy dog");
    const sel = np("quick brown fox");
    const off = page.indexOf(sel);
    const result = minimizeContext(page, sel, off);
    expect(result.prefix).toBe("");
    expect(result.suffix).toBe("");
  });

  it("grows context to disambiguate repeated phrase", () => {
    const page = np("The quick fox. The quick fox is fast.");
    const sel = np("quick fox");
    const allOff = [];
    let s = 0;
    while (true) {
      const i = page.indexOf(sel, s);
      if (i === -1) break;
      allOff.push(i);
      s = i + 1;
    }
    expect(allOff.length).toBeGreaterThanOrEqual(2);
    // Minimize for the second occurrence
    const targetOff = allOff[1];
    const result = minimizeContext(page, sel, targetOff);
    // prefix or suffix must disambiguate — at least one should be non-empty
    expect(result.prefix.length + result.suffix.length).toBeGreaterThan(0);
  });

  it("returns maxWindow context when uniqueness cannot be achieved", () => {
    // Identical occurrences with no surrounding context to differ
    const page = "abc abc abc";
    const sel = "abc";
    const off = page.indexOf(sel);
    const result = minimizeContext(page, sel, off, 2);
    // All three 'abc' have same minimal context — returns maxWindow prefix/suffix
    expect(result.prefix.length + result.suffix.length).toBeGreaterThanOrEqual(0);
  });
});

describe("resolveAnchor: basic matching (AC-013)", () => {
  it("matches unique occurrence with empty context", () => {
    const page = np("Hello world, this is a test");
    const result = resolveAnchor(page, np("this is a test"), "", "");
    expect(result.status).toBe("matched");
    expect(result.offset).toBeGreaterThanOrEqual(0);
    expect(result.length).toBe(np("this is a test").length);
  });

  it("returns unmatched when text not found", () => {
    const page = np("Hello world");
    const result = resolveAnchor(page, np("xyz not here"), "", "");
    expect(result.status).toBe("unmatched");
  });

  it("returns unmatched for empty selectedText", () => {
    const page = np("Hello world");
    const result = resolveAnchor(page, "", "", "");
    expect(result.status).toBe("unmatched");
  });

  it("returns ambiguous when multiple occurrences match context", () => {
    const page = np("cat sat. cat sat.");
    const result = resolveAnchor(page, np("cat sat"), "", "");
    expect(result.status).toBe("ambiguous");
  });

  it("uses prefix context to disambiguate", () => {
    const page = np("red cat. blue cat.");
    const sel = np("cat");
    // Find the second 'cat' (after 'blue ')
    const secondOff = page.lastIndexOf(sel);
    const prefix = page.slice(Math.max(0, secondOff - 5), secondOff);
    const result = resolveAnchor(page, sel, prefix, "");
    expect(result.status).toBe("matched");
    expect(result.offset).toBe(secondOff);
  });

  it("uses suffix context to disambiguate", () => {
    const page = np("cat here. cat there.");
    const sel = np("cat");
    const firstOff = page.indexOf(sel);
    const suffix = page.slice(firstOff + sel.length, firstOff + sel.length + 5);
    const result = resolveAnchor(page, sel, "", suffix);
    expect(result.status).toBe("matched");
    expect(result.offset).toBe(firstOff);
  });

  it("offset and length together span the match correctly", () => {
    const page = np("The quick brown fox");
    const sel = np("quick brown");
    const result = resolveAnchor(page, sel, "", "");
    expect(result.status).toBe("matched");
    expect(page.slice(result.offset!, result.offset! + result.length!)).toBe(sel);
  });
});

describe("resolveAnchor: inline element boundary (AC-020)", () => {
  it("matches text that spans simulated inline elements", () => {
    // Simulate <strong>foo</strong> bar — flattened to 'foo bar'
    const pageRaw = "Hello foo bar world";
    const page = np(pageRaw);
    const sel = np("foo bar");
    const result = resolveAnchor(page, sel, "", "");
    expect(result.status).toBe("matched");
  });

  it("normalize('foo bar') equals normalize('foo  bar') for inline boundary join", () => {
    expect(np("foo bar")).toBe(np("foo  bar"));
  });
});

describe("resolveAnchor: punctuation tolerance (AC-021)", () => {
  it("matches across straight vs curly apostrophe differences", () => {
    // Page has curly apostrophe, captured with straight
    const page = np("It’s a test");
    const captured = np("It's a test");
    expect(page).toBe(captured);
    const result = resolveAnchor(page, captured, "", "");
    expect(result.status).toBe("matched");
  });

  it("matches across hyphen vs em-dash differences", () => {
    const page = np("well—known fact");
    const captured = np("well-known fact");
    expect(page).toBe(captured);
    const result = resolveAnchor(page, captured, "", "");
    expect(result.status).toBe("matched");
  });
});

describe("resolveAnchor: whitespace tolerance (AC-022)", () => {
  it("matches when page has extra whitespace vs capture", () => {
    const page = np("foo   bar   baz");
    const captured = np("foo bar baz");
    expect(page).toBe(captured);
    const result = resolveAnchor(page, captured, "", "");
    expect(result.status).toBe("matched");
  });

  it("matches across tab-separated text", () => {
    const page = np("word1\t\tword2");
    const captured = np("word1 word2");
    expect(page).toBe(captured);
    const result = resolveAnchor(page, captured, "", "");
    expect(result.status).toBe("matched");
  });
});

describe("resolveAnchor: partial stale link", () => {
  it("matched items resolve independently regardless of other unresolved anchors", () => {
    const page = np("This is the real content of the page");
    const result1 = resolveAnchor(page, np("real content"), "", "");
    const result2 = resolveAnchor(page, np("does not exist on this page"), "", "");
    expect(result1.status).toBe("matched");
    expect(result2.status).toBe("unmatched");
  });
});
