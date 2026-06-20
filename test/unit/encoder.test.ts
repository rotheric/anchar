import { describe, it, expect } from "vitest";
import {
  encode,
  decode,
  toUrlFragment,
  parseExtensionFragment,
  stripExtensionFragment,
  decodeFromFragment,
} from "../../src/encoder/index.js";
import { encodeBase64Url, decodeBase64Url } from "../../src/encoder/base64.js";
import { encodeVarint, decodeVarint } from "../../src/encoder/varint.js";
import type { SelectionItem } from "../../src/shared/types.js";
import {
  FRAGMENT_MARKER,
  PAYLOAD_VERSION,
  MAX_FRAGMENT_PAYLOAD_BYTES,
  MAX_FRAGMENT_B64_CHARS,
  MAX_URL_BYTES,
} from "../../src/shared/config.js";

function makeItem(id: string, sel: string, pre = "", suf = "", order = 0): SelectionItem {
  return {
    id,
    displayText: sel.slice(0, 80),
    selectedTextNormalized: sel,
    prefixContextNormalized: pre,
    suffixContextNormalized: suf,
    captureOrder: order,
    userOrder: order,
    status: "ready",
  };
}

// FIXTURE-04-001: pre-computed test vectors
const FIXTURE_ITEMS_1 = [makeItem("a", "hello world", "", "", 0)];
const FIXTURE_ITEMS_2 = [
  makeItem("a", "first selection", "the ", " here", 0),
  makeItem("b", "second selection", "", ".", 1),
];

describe("varint: encode/decode", () => {
  it("encodes 0 as single zero byte", () => {
    const out: number[] = [];
    encodeVarint(0, out);
    expect(out).toEqual([0]);
  });
  it("encodes 127 as single byte", () => {
    const out: number[] = [];
    encodeVarint(127, out);
    expect(out).toEqual([127]);
  });
  it("encodes 128 as two bytes", () => {
    const out: number[] = [];
    encodeVarint(128, out);
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(0x80);
    expect(out[1]).toBe(0x01);
  });
  it("round-trips various values", () => {
    for (const v of [0, 1, 127, 128, 255, 256, 16383, 16384, 268435455]) {
      const out: number[] = [];
      encodeVarint(v, out);
      const [decoded] = decodeVarint(new Uint8Array(out), 0);
      expect(decoded).toBe(v);
    }
  });
  it("throws on negative value", () => {
    expect(() => encodeVarint(-1, [])).toThrow();
  });
  it("throws on truncated varint", () => {
    expect(() => decodeVarint(new Uint8Array([0x80]), 0)).toThrow();
  });
});

describe("base64url: encode/decode (AC-009)", () => {
  it("output contains only URL-safe chars", () => {
    const b = new Uint8Array([0, 1, 2, 255, 128, 63]);
    const encoded = encodeBase64Url(b);
    expect(/^[A-Za-z0-9_-]*$/.test(encoded)).toBe(true);
  });
  it("output has no = padding", () => {
    const b = new Uint8Array([1, 2, 3]);
    expect(encodeBase64Url(b)).not.toContain("=");
  });
  it("round-trips single byte", () => {
    for (let i = 0; i < 256; i++) {
      const b = new Uint8Array([i]);
      const decoded = decodeBase64Url(encodeBase64Url(b));
      expect(decoded[0]).toBe(i);
    }
  });
  it("round-trips various lengths", () => {
    for (let len = 0; len <= 10; len++) {
      const b = new Uint8Array(len).map((_, i) => (i * 37 + 13) % 256);
      const decoded = decodeBase64Url(encodeBase64Url(b));
      expect(Array.from(decoded)).toEqual(Array.from(b));
    }
  });
  it("throws on invalid characters", () => {
    expect(() => decodeBase64Url("abc=")).toThrow();
    expect(() => decodeBase64Url("abc+")).toThrow();
    expect(() => decodeBase64Url("abc/")).toThrow();
  });
  it("empty input encodes to empty string and decodes back", () => {
    expect(encodeBase64Url(new Uint8Array(0))).toBe("");
    expect(decodeBase64Url("")).toHaveLength(0);
  });
});

describe("encode: version byte (AC-009)", () => {
  it("first byte of payload is PAYLOAD_VERSION (0x01)", () => {
    const payload = encode(FIXTURE_ITEMS_1);
    expect(payload[0]).toBe(PAYLOAD_VERSION);
    expect(payload[0]).toBe(0x01);
  });
  it("encodes zero items to 2 bytes (version + count=0)", () => {
    const payload = encode([]);
    expect(payload.length).toBe(2);
    expect(payload[0]).toBe(0x01);
    expect(payload[1]).toBe(0x00);
  });
  it("encodes single item without throwing", () => {
    expect(() => encode(FIXTURE_ITEMS_1)).not.toThrow();
  });
  it("encodes multiple items without throwing", () => {
    expect(() => encode(FIXTURE_ITEMS_2)).not.toThrow();
  });
});

describe("encode/decode: round-trip (AC-009)", () => {
  it("single item round-trips", () => {
    const items = FIXTURE_ITEMS_1;
    const decoded = decode(encode(items));
    expect(decoded).toHaveLength(1);
    expect(decoded[0].selectedTextNormalized).toBe(items[0].selectedTextNormalized);
    expect(decoded[0].prefixContextNormalized).toBe(items[0].prefixContextNormalized);
    expect(decoded[0].suffixContextNormalized).toBe(items[0].suffixContextNormalized);
  });
  it("multiple items round-trip in order", () => {
    const decoded = decode(encode(FIXTURE_ITEMS_2));
    expect(decoded).toHaveLength(2);
    expect(decoded[0].selectedTextNormalized).toBe("first selection");
    expect(decoded[0].prefixContextNormalized).toBe("the ");
    expect(decoded[0].suffixContextNormalized).toBe(" here");
    expect(decoded[1].selectedTextNormalized).toBe("second selection");
    expect(decoded[1].prefixContextNormalized).toBe("");
    expect(decoded[1].suffixContextNormalized).toBe(".");
  });
  it("round-trip preserves UTF-8 content", () => {
    const item = makeItem("u", "café résumé naïve", "à ", " là");
    const decoded = decode(encode([item]));
    expect(decoded[0].selectedTextNormalized).toBe("café résumé naïve");
    expect(decoded[0].prefixContextNormalized).toBe("à ");
    expect(decoded[0].suffixContextNormalized).toBe(" là");
  });
  it("decode throws on empty payload", () => {
    expect(() => decode(new Uint8Array(0))).toThrow();
  });
  it("decode throws on wrong version byte", () => {
    const bad = new Uint8Array([0x02, 0x00]);
    expect(() => decode(bad)).toThrow("unsupported payload version");
  });
  it("decode throws on truncated payload", () => {
    const good = encode(FIXTURE_ITEMS_1);
    expect(() => decode(good.slice(0, 3))).toThrow();
  });
});

describe("toUrlFragment: format (AC-008)", () => {
  it("returns a URL with exactly one # character", () => {
    const result = toUrlFragment(FIXTURE_ITEMS_1, "https://example.com/page");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const hashes = (result.url.match(/#/g) ?? []).length;
    expect(hashes).toBe(1);
  });
  it("fragment starts with h1= (AC-008 marker)", () => {
    const result = toUrlFragment(FIXTURE_ITEMS_1, "https://example.com/page");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const fragment = result.url.split("#")[1];
    expect(fragment.startsWith(FRAGMENT_MARKER)).toBe(true);
    expect(fragment.startsWith("h1=")).toBe(true);
  });
  it("payload after marker contains only URL-safe base64 chars (AC-009)", () => {
    const result = toUrlFragment(FIXTURE_ITEMS_1, "https://example.com/page");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const fragment = result.url.split("#")[1];
    const payload = fragment.slice(FRAGMENT_MARKER.length);
    expect(/^[A-Za-z0-9_-]+$/.test(payload)).toBe(true);
  });
  it("base64 payload after h1= marker has no = padding (AC-009)", () => {
    const result = toUrlFragment(FIXTURE_ITEMS_1, "https://example.com/page");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const fragment = result.url.split("#")[1];
    // The payload after "h1=" must not contain =
    const payload = fragment.slice("h1=".length);
    expect(payload).not.toContain("=");
  });
  it("base URL is preserved before the fragment", () => {
    const base = "https://example.com/some/path?q=1";
    const result = toUrlFragment(FIXTURE_ITEMS_1, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.url.startsWith(base)).toBe(true);
  });
  it("strips existing extension fragment before appending new one (AC-008)", () => {
    const base = "https://example.com/page#h1=abc123";
    const result = toUrlFragment(FIXTURE_ITEMS_1, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const hashes = (result.url.match(/#/g) ?? []).length;
    expect(hashes).toBe(1);
  });
  it("preserves native anchors and appends the extension payload after ':~:' (Codex F4)", () => {
    const base = "https://example.com/page#section1";
    const result = toUrlFragment(FIXTURE_ITEMS_1, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Native anchor must survive so SPA routes and section links still work
    expect(result.url).toContain("#section1:~:h1=");
    // Still exactly one '#' in the final URL
    const hashes = (result.url.match(/#/g) ?? []).length;
    expect(hashes).toBe(1);
  });
  it("replaces a W3C Text Fragment (it conflicts with our replay) (Codex F4)", () => {
    const base = "https://example.com/page#:~:text=hello";
    const result = toUrlFragment(FIXTURE_ITEMS_1, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.url).not.toContain(":~:text=");
    expect(result.url).toContain("#h1=");
  });
  it("preserves a named anchor that coexists with a prior W3C Text Fragment", () => {
    const base = "https://example.com/page#section2:~:text=hello";
    const result = toUrlFragment(FIXTURE_ITEMS_1, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.url).toContain("#section2:~:h1=");
    expect(result.url).not.toContain(":~:text=");
  });
  it("replaces an existing '<anchor>:~:h1=...' extension fragment in place", () => {
    const base = "https://example.com/page#section3:~:h1=oldpayload";
    const result = toUrlFragment(FIXTURE_ITEMS_1, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.url).toContain("#section3:~:h1=");
    expect(result.url).not.toContain("oldpayload");
  });
  it("returns empty_list error for empty items (AC-010)", () => {
    const result = toUrlFragment([], "https://example.com/page");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("empty_list");
  });
});

describe("toUrlFragment: size limits (AC-010)", () => {
  it("returns too_large error when fragment payload exceeds 6144 bytes", () => {
    // Build items that will exceed the limit
    const longText = "a".repeat(1000);
    const items = Array.from({ length: 7 }, (_, i) =>
      makeItem(`x${i}`, longText, longText.slice(0, 32), longText.slice(0, 32), i),
    );
    const result = toUrlFragment(items, "https://example.com/");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("too_large");
  });
  it("does not write to clipboard on too_large error", () => {
    const longText = "b".repeat(1000);
    const items = Array.from({ length: 8 }, (_, i) => makeItem(`y${i}`, longText, "", "", i));
    const result = toUrlFragment(items, "https://example.com/");
    // The result is an error object — no URL is produced, so nothing would be written
    expect(result.ok).toBe(false);
  });
  it("MAX_FRAGMENT_PAYLOAD_BYTES is 6144", () => {
    expect(MAX_FRAGMENT_PAYLOAD_BYTES).toBe(6144);
  });
  it("MAX_URL_BYTES is 8192", () => {
    expect(MAX_URL_BYTES).toBe(8192);
  });
});

describe("parseExtensionFragment and decodeFromFragment", () => {
  it("parseExtensionFragment returns payload for valid fragment", () => {
    const result = toUrlFragment(FIXTURE_ITEMS_1, "https://example.com");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const hash = result.url.split("#")[1];
    const b64 = parseExtensionFragment(hash);
    expect(b64).not.toBeNull();
    expect(typeof b64).toBe("string");
  });
  it("parseExtensionFragment returns null for non-extension fragment", () => {
    expect(parseExtensionFragment("section-1")).toBeNull();
    expect(parseExtensionFragment("#some-anchor")).toBeNull();
    expect(parseExtensionFragment("")).toBeNull();
  });
  it("parseExtensionFragment handles # prefix or no prefix", () => {
    const b64 = "abc";
    expect(parseExtensionFragment(`h1=${b64}`)).toBe(b64);
    expect(parseExtensionFragment(`#h1=${b64}`)).toBe(b64);
  });
  it("decodeFromFragment round-trips through toUrlFragment (AC-012)", () => {
    const result = toUrlFragment(FIXTURE_ITEMS_2, "https://example.com/page");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const fragment = "#" + result.url.split("#")[1];
    const decoded = decodeFromFragment(fragment);
    expect(decoded).not.toBeNull();
    expect(decoded!).toHaveLength(2);
    expect(decoded![0].selectedTextNormalized).toBe("first selection");
    expect(decoded![1].selectedTextNormalized).toBe("second selection");
  });
  it("decodeFromFragment returns null for malformed base64 (AC-023 safe failure)", () => {
    expect(decodeFromFragment("#h1=!!!invalid!!!")).toBeNull();
  });
  it("decodeFromFragment returns null for non-extension fragment", () => {
    expect(decodeFromFragment("#section-2")).toBeNull();
    expect(decodeFromFragment("")).toBeNull();
  });
  it("decodeFromFragment returns null for corrupted payload (AC-023)", () => {
    // Valid base64 chars but invalid payload content
    expect(decodeFromFragment("#h1=AAAA")).toBeNull();
  });
});

describe("decode-side resource caps (untrusted location.hash)", () => {
  it("decodeFromFragment rejects an oversized fragment by string length", () => {
    // A multi-megabyte but otherwise well-formed base64url body must be refused
    // without decoding — guards against memory/CPU work forced by a hostile URL.
    const huge = "A".repeat(MAX_FRAGMENT_B64_CHARS + 4);
    expect(decodeFromFragment(`#${FRAGMENT_MARKER}${huge}`)).toBeNull();
  });

  it("decodeFromFragment accepts a fragment right at the length cap shape", () => {
    // A real, in-bounds payload still round-trips (the cap doesn't reject valid input).
    const result = toUrlFragment(FIXTURE_ITEMS_2, "https://example.com/p");
    expect(result.ok).toBe(true);
    if (result.ok) {
      const frag = result.url.slice(result.url.indexOf("#"));
      expect(decodeFromFragment(frag)).not.toBeNull();
    }
  });

  it("decode() rejects a raw payload larger than the byte cap", () => {
    const oversized = new Uint8Array(MAX_FRAGMENT_PAYLOAD_BYTES + 1);
    oversized[0] = PAYLOAD_VERSION;
    expect(() => decode(oversized)).toThrow(/too large/);
  });

  it("decode() rejects an implausible item count before allocating", () => {
    // version byte + a varint claiming a huge item count, with no item data.
    const bytes: number[] = [PAYLOAD_VERSION];
    encodeVarint(1_000_000, bytes);
    expect(() => decode(new Uint8Array(bytes))).toThrow(/implausible item count/);
  });
});

describe("stripExtensionFragment", () => {
  it("strips hash from URL", () => {
    expect(stripExtensionFragment("https://example.com/page#h1=abc")).toBe(
      "https://example.com/page",
    );
  });
  it("returns URL unchanged when no hash", () => {
    expect(stripExtensionFragment("https://example.com/page")).toBe("https://example.com/page");
  });
  it("preserves native anchors (Codex F4)", () => {
    expect(stripExtensionFragment("https://example.com/page#section")).toBe(
      "https://example.com/page#section",
    );
  });
  it("strips only the extension tail when an anchor is present", () => {
    expect(stripExtensionFragment("https://example.com/page#section:~:h1=abc")).toBe(
      "https://example.com/page#section",
    );
  });
  it("strips W3C Text Fragments entirely when no named anchor is present", () => {
    expect(stripExtensionFragment("https://example.com/page#:~:text=hello")).toBe(
      "https://example.com/page",
    );
  });
});

describe("parseExtensionFragment — Codex F4 co-existence", () => {
  it("extracts payload from '<anchor>:~:h1=<b64>'", () => {
    expect(parseExtensionFragment("section:~:h1=payload")).toBe("payload");
    expect(parseExtensionFragment("#section:~:h1=payload")).toBe("payload");
  });
  it("returns null for a native anchor with no extension payload", () => {
    expect(parseExtensionFragment("section-only")).toBeNull();
    expect(parseExtensionFragment("#section:~:text=foo")).toBeNull();
  });
});
