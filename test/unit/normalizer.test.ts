import { describe, it, expect } from "vitest";
import { normalize, flattenPageText } from "../../src/normalizer/index.js";

describe("normalize: whitespace", () => {
  it("trims leading whitespace", () => expect(normalize("  hello")).toBe("hello"));
  it("trims trailing whitespace", () => expect(normalize("hello  ")).toBe("hello"));
  it("collapses internal spaces", () => expect(normalize("foo   bar")).toBe("foo bar"));
  it("collapses tabs", () => expect(normalize("foo\t\tbar")).toBe("foo bar"));
  it("collapses newlines", () => expect(normalize("foo\n\nbar")).toBe("foo bar"));
  it("collapses mixed whitespace", () =>
    expect(normalize("  foo  \n  bar\t baz  ")).toBe("foo bar baz"));
  it("returns empty for whitespace-only", () => expect(normalize("   \t\n  ")).toBe(""));
  it("returns empty for empty string", () => expect(normalize("")).toBe(""));
});

describe("normalize: ASCII punctuation folding", () => {
  it("removes straight apostrophe", () => expect(normalize("don't")).toBe("dont"));
  it("removes period", () => expect(normalize("Mr. Smith")).toBe("Mr Smith"));
  it("removes comma", () => expect(normalize("one, two")).toBe("one two"));
  it("removes hyphen", () => expect(normalize("well-known")).toBe("wellknown"));
  it("removes exclamation", () => expect(normalize("Hello!")).toBe("Hello"));
  it("removes question mark", () => expect(normalize("How?")).toBe("How"));
  it("removes colon", () => expect(normalize("Note: text")).toBe("Note text"));
  it("removes semicolon", () => expect(normalize("a; b")).toBe("a b"));
  it("removes parentheses", () => expect(normalize("foo (bar)")).toBe("foo bar"));
  it("removes brackets", () => expect(normalize("foo [bar]")).toBe("foo bar"));
  it("removes slash", () => expect(normalize("and/or")).toBe("andor"));
  it("removes backslash", () => expect(normalize("a\\b")).toBe("ab"));
  it("removes double quote", () => expect(normalize('"quoted"')).toBe("quoted"));
  it("removes hash", () => expect(normalize("#tag")).toBe("tag"));
});

describe("normalize: Unicode punctuation folding (AC-021)", () => {
  it("removes curly right single quote (don’t)", () => {
    expect(normalize("don’t")).toBe("dont");
  });
  it("removes curly left single quote (‘word)", () => {
    expect(normalize("‘word")).toBe("word");
  });
  it("removes curly double quotes", () => {
    expect(normalize("“hello”")).toBe("hello");
  });
  it("removes em-dash", () => {
    expect(normalize("foo—bar")).toBe("foobar");
  });
  it("removes en-dash", () => {
    expect(normalize("2010–2020")).toBe("20102020");
  });
  it("removes ellipsis character", () => {
    expect(normalize("wait…more")).toBe("waitmore");
  });
  it("straight apostrophe and curly apostrophe normalize to same string (AC-021)", () => {
    expect(normalize("don't")).toBe(normalize("don’t"));
  });
  it("straight double-quote and curly double-quotes normalize to same string", () => {
    expect(normalize('"hello"')).toBe(normalize("“hello”"));
  });
});

describe("normalize: NFC normalization", () => {
  it("NFC-normalizes combining characters", () => {
    // é as e + combining acute (NFD) should normalize same as precomposed é (NFC)
    const nfd = "é"; // e + combining acute
    const nfc = "é"; // precomposed é
    expect(normalize(nfd)).toBe(normalize(nfc));
  });
});

describe("normalize: idempotency", () => {
  it("normalize is idempotent on plain text", () => {
    const t = "hello world";
    expect(normalize(normalize(t))).toBe(normalize(t));
  });
  it("normalize is idempotent on punctuation-heavy text", () => {
    const t = "It’s a “wonderful” life—truly!";
    expect(normalize(normalize(t))).toBe(normalize(t));
  });
  it("normalize is idempotent on whitespace-heavy text", () => {
    const t = "  foo   \n\n  bar\t\tbaz  ";
    expect(normalize(normalize(t))).toBe(normalize(t));
  });
});

describe("normalize: inline-element boundary text (AC-020)", () => {
  it("adjacent text nodes joined with space normalize correctly", () => {
    // Simulates <strong>foo</strong> bar — text nodes: ["foo", " bar"]
    expect(flattenPageText(["foo", " bar"])).toBe("foo bar");
  });
  it("flattenPageText joins nodes and normalizes as continuous text", () => {
    expect(flattenPageText(["Hello", "world", "and", "beyond"])).toBe("Hello world and beyond");
  });
  it("flattenPageText handles empty nodes", () => {
    expect(flattenPageText(["foo", "", "bar"])).toBe("foo bar");
  });
  it("flattenPageText with punctuation-split nodes", () => {
    // <strong>don't</strong> worry
    expect(flattenPageText(["don’t", "worry"])).toBe("dont worry");
  });
});

describe("normalize: whitespace-tolerance (AC-022)", () => {
  it("double-space and single-space produce same result", () => {
    expect(normalize("foo  bar")).toBe(normalize("foo bar"));
  });
  it("tab and space produce same result", () => {
    expect(normalize("foo\tbar")).toBe(normalize("foo bar"));
  });
  it("newline and space produce same result", () => {
    expect(normalize("foo\nbar")).toBe(normalize("foo bar"));
  });
  it("complex: normalize('foo  \\n  bar') === 'foo bar'", () => {
    expect(normalize("foo  \n  bar")).toBe("foo bar");
  });
});
