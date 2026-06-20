import { describe, it, expect } from "vitest";
import {
  FRAGMENT_MARKER,
  PAYLOAD_VERSION,
  MAX_URL_BYTES,
  MAX_FRAGMENT_PAYLOAD_BYTES,
  MAX_CONTEXT_CHARS,
  HIGHLIGHT_CLASS,
  CAPTURE_COMMAND,
} from "../../src/shared/config.js";

describe("scaffold: shared config constants", () => {
  it("fragment marker is h1=", () => {
    expect(FRAGMENT_MARKER).toBe("h1=");
  });

  it("payload version is 1", () => {
    expect(PAYLOAD_VERSION).toBe(1);
  });

  it("max URL bytes is 8192", () => {
    expect(MAX_URL_BYTES).toBe(8192);
  });

  it("max fragment payload bytes is 6144", () => {
    expect(MAX_FRAGMENT_PAYLOAD_BYTES).toBe(6144);
  });

  it("max context chars is 32", () => {
    expect(MAX_CONTEXT_CHARS).toBe(32);
  });

  it("highlight class is anchar-highlight-active", () => {
    expect(HIGHLIGHT_CLASS).toBe("anchar-highlight-active");
  });

  it("capture command name is capture_selection", () => {
    expect(CAPTURE_COMMAND).toBe("capture_selection");
  });

  it("fragment payload budget is less than max URL size", () => {
    expect(MAX_FRAGMENT_PAYLOAD_BYTES).toBeLessThan(MAX_URL_BYTES);
  });
});

describe("scaffold: module contracts", () => {
  // normalizer and resolver are real implementations (story 03 resolved the stubs)
  it("normalizer normalize() returns a string (real impl)", async () => {
    const { normalize } = await import("../../src/normalizer/index.js");
    expect(typeof normalize("hello")).toBe("string");
  });

  it("resolver flattenPageText() returns a string (real impl)", async () => {
    const { flattenPageText } = await import("../../src/resolver/index.js");
    expect(typeof flattenPageText(["hello", "world"])).toBe("string");
  });

  it("resolver resolveAnchor() returns a result object (real impl)", async () => {
    const { resolveAnchor } = await import("../../src/resolver/index.js");
    const result = resolveAnchor("hello world", "hello", "", "");
    expect(["matched", "unmatched", "ambiguous"]).toContain(result.status);
  });

  // encoder is a real implementation (story 04 resolved the stubs)
  it("encoder encode() returns a Uint8Array (real impl)", async () => {
    const { encode } = await import("../../src/encoder/index.js");
    expect(encode([])).toBeInstanceOf(Uint8Array);
  });

  it("encoder decode() throws meaningful error on empty payload (real impl)", async () => {
    const { decode } = await import("../../src/encoder/index.js");
    expect(() => decode(new Uint8Array())).toThrow("empty payload");
  });

  it("highlight-renderer activate/deactivate are real functions (story 05 impl)", async () => {
    const mod = await import("../../src/highlight-renderer/index.js");
    expect(typeof mod.activate).toBe("function");
    expect(typeof mod.deactivate).toBe("function");
    expect(typeof mod.deactivateAllHighlights).toBe("function");
  });
});

describe("scaffold: chrome manifest is valid JSON with required fields", () => {
  it("chrome manifest has manifest_version 3", async () => {
    const manifest = (await import("../../packaging/chrome/manifest.json", {
      assert: { type: "json" },
    })) as { default: Record<string, unknown> };
    expect(manifest.default.manifest_version).toBe(3);
    expect(manifest.default.name).toBeTruthy();
    expect((manifest.default.permissions as string[]).includes("sidePanel")).toBe(true);
    expect(manifest.default.commands).toBeTruthy();
  });

  it("firefox manifest has manifest_version 3 and sidebar_action", async () => {
    const manifest = (await import("../../packaging/firefox/manifest.json", {
      assert: { type: "json" },
    })) as { default: Record<string, unknown> };
    expect(manifest.default.manifest_version).toBe(3);
    expect(manifest.default.sidebar_action).toBeTruthy();
    expect(manifest.default.commands).toBeTruthy();
  });
});
