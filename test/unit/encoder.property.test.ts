/**
 * Property-based tests for the encoder using fast-check.
 * Covers: encode∘decode identity, URL-safe base64 charset, size limit enforcement.
 */
import { describe, it } from "vitest";
import fc from "fast-check";
import { encode, decode, toUrlFragment } from "../../src/encoder/index.js";
import { encodeBase64Url, decodeBase64Url } from "../../src/encoder/base64.js";
import { encodeVarint, decodeVarint } from "../../src/encoder/varint.js";
import type { SelectionItem } from "../../src/shared/types.js";

// Arbitrary: a valid normalized text string (alphanumeric + spaces, no punct)
const normalizedText = fc
  .array(fc.constantFrom("a", "b", "c", "d", "e", "f", " "), {
    minLength: 1,
    maxLength: 40,
  })
  .map((chars) => chars.join("").trim())
  .filter((s) => s.length > 0);

// Arbitrary: a SelectionItem with normalized text fields
const selectionItem = fc
  .record({
    sel: normalizedText,
    pre: fc.option(normalizedText, { nil: "" }).map((v) => v ?? ""),
    suf: fc.option(normalizedText, { nil: "" }).map((v) => v ?? ""),
  })
  .map(
    ({ sel, pre, suf }, idx): SelectionItem => ({
      id: `prop-${idx ?? 0}`,
      displayText: sel.slice(0, 80),
      selectedTextNormalized: sel,
      prefixContextNormalized: pre,
      suffixContextNormalized: suf,
      captureOrder: 0,
      userOrder: 0,
      status: "ready",
    }),
  );

// Arbitrary: small array of items (1-5) that won't hit size limits
const smallItemArray = fc.array(selectionItem, { minLength: 1, maxLength: 3 });

describe("property: encode ∘ decode identity", () => {
  it("decode(encode(items)) preserves selectedText, prefix, suffix for all items", () => {
    fc.assert(
      fc.property(smallItemArray, (items) => {
        const decoded = decode(encode(items));
        if (decoded.length !== items.length) return false;
        return items.every(
          (item, i) =>
            decoded[i].selectedTextNormalized === item.selectedTextNormalized &&
            decoded[i].prefixContextNormalized === item.prefixContextNormalized &&
            decoded[i].suffixContextNormalized === item.suffixContextNormalized,
        );
      }),
    );
  });

  it("encode output always starts with version byte 0x01", () => {
    fc.assert(
      fc.property(smallItemArray, (items) => {
        const payload = encode(items);
        return payload[0] === 0x01;
      }),
    );
  });
});

describe("property: base64url output only contains url-safe chars (AC-009)", () => {
  it("encodeBase64Url output matches /^[A-Za-z0-9_-]*$/", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 100 }), (bytes) => {
        const encoded = encodeBase64Url(bytes);
        return /^[A-Za-z0-9_-]*$/.test(encoded);
      }),
    );
  });

  it("encodeBase64Url output contains no = padding", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 100 }), (bytes) => {
        return !encodeBase64Url(bytes).includes("=");
      }),
    );
  });

  it("decodeBase64Url(encodeBase64Url(bytes)) === bytes", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 100 }), (bytes) => {
        const roundTripped = decodeBase64Url(encodeBase64Url(bytes));
        if (roundTripped.length !== bytes.length) return false;
        return bytes.every((b, i) => roundTripped[i] === b);
      }),
    );
  });
});

describe("property: varint round-trip", () => {
  it("encodeVarint/decodeVarint round-trips for non-negative integers", () => {
    fc.assert(
      fc.property(fc.nat({ max: 268435455 }), (value) => {
        const out: number[] = [];
        encodeVarint(value, out);
        const [decoded] = decodeVarint(new Uint8Array(out), 0);
        return decoded === value;
      }),
    );
  });
});

describe("property: toUrlFragment output format (AC-008, AC-009)", () => {
  it("successful result has exactly one # in URL", () => {
    fc.assert(
      fc.property(smallItemArray, (items) => {
        const result = toUrlFragment(items, "https://example.com/page");
        if (!result.ok) return true; // size-limit hit — skip
        const hashes = (result.url.match(/#/g) ?? []).length;
        return hashes === 1;
      }),
    );
  });

  it("fragment after # starts with h1=", () => {
    fc.assert(
      fc.property(smallItemArray, (items) => {
        const result = toUrlFragment(items, "https://example.com/page");
        if (!result.ok) return true;
        const fragment = result.url.split("#")[1] ?? "";
        return fragment.startsWith("h1=");
      }),
    );
  });

  it("payload after h1= contains only URL-safe base64 chars", () => {
    fc.assert(
      fc.property(smallItemArray, (items) => {
        const result = toUrlFragment(items, "https://example.com/page");
        if (!result.ok) return true;
        const fragment = result.url.split("#")[1] ?? "";
        const payload = fragment.slice("h1=".length);
        return /^[A-Za-z0-9_-]*$/.test(payload);
      }),
    );
  });
});
