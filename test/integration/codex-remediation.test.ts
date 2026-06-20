/**
 * Targeted tests for the four Codex adversarial-review findings addressed after
 * initial epic acceptance. Each describe block pins one finding:
 *   F1: Captured items embed real prefix/suffix context
 *   F2: Late-opening panels receive the replay snapshot via GET_REPLAY_STATE
 *   F3: Cross-block ranges are highlighted safely (no silent failure)
 *   F4: toUrlFragment preserves native anchors instead of erasing them
 */

import { describe, it, expect, beforeEach } from "vitest";
import { Window } from "happy-dom";

import { captureSelectionWithContext } from "../../src/selection-capture/orchestrate.js";
import { resetCaptureCounter } from "../../src/selection-capture/index.js";
import { resolveAnchor } from "../../src/resolver/index.js";
import { flattenPageText } from "../../src/normalizer/index.js";
import { buildTextMap } from "../../src/replay/text-map.js";
import {
  activate,
  deactivate,
  deactivateAllHighlights,
} from "../../src/highlight-renderer/index.js";
import { HIGHLIGHT_CLASS } from "../../src/shared/config.js";
import { toUrlFragment, decodeFromFragment } from "../../src/encoder/index.js";
import type { SelectionItem } from "../../src/shared/types.js";

function installDom(html: string): { window: Window; document: Document } {
  const window = new Window();
  (globalThis as { window?: unknown }).window = window;
  (globalThis as { document?: unknown }).document = window.document;
  (globalThis as { Range?: unknown }).Range = (window as unknown as { Range: typeof Range }).Range;
  (globalThis as { NodeFilter?: unknown }).NodeFilter = (
    window as unknown as { NodeFilter: typeof NodeFilter }
  ).NodeFilter;
  window.document.body.innerHTML = html;
  return { window, document: window.document as unknown as Document };
}

function makeItem(sel: string, prefix = "", suffix = ""): SelectionItem {
  return {
    id: `item-${sel}`,
    displayText: sel,
    selectedTextNormalized: sel,
    prefixContextNormalized: prefix,
    suffixContextNormalized: suffix,
    captureOrder: 0,
    userOrder: 0,
    status: "ready",
  };
}

// ── F1: Real prefix/suffix capture ────────────────────────────────────────────

describe("Codex F1: captureSelectionWithContext embeds disambiguating context", () => {
  beforeEach(() => resetCaptureCounter());

  it("stores non-empty prefix/suffix when the selected text repeats on the page", () => {
    const { document } = installDom(`
      <p>Alpha apple beta.</p>
      <p>Gamma apple delta.</p>
      <p>Epsilon apple zeta.</p>
    `);

    // Select the SECOND occurrence of "apple" (inside the Gamma paragraph)
    const gammaText = document.querySelectorAll("p")[1].firstChild as Text;
    const appleStart = gammaText.nodeValue!.indexOf("apple");
    const range = document.createRange();
    range.setStart(gammaText, appleStart);
    range.setEnd(gammaText, appleStart + "apple".length);

    const item = captureSelectionWithContext(range, "apple", document);
    expect(item).not.toBeNull();
    expect(item!.selectedTextNormalized).toBe("apple");

    // Real context must be recorded — not empty
    expect(item!.prefixContextNormalized.length).toBeGreaterThan(0);
    expect(item!.suffixContextNormalized.length).toBeGreaterThan(0);
  });

  it("real context is sufficient for resolveAnchor to pick the correct occurrence", () => {
    const { document } = installDom(`
      <p>one widget here.</p>
      <p>two widget here.</p>
      <p>three widget here.</p>
    `);

    const targetText = document.querySelectorAll("p")[1].firstChild as Text;
    const widgetStart = targetText.nodeValue!.indexOf("widget");
    const range = document.createRange();
    range.setStart(targetText, widgetStart);
    range.setEnd(targetText, widgetStart + "widget".length);

    const item = captureSelectionWithContext(range, "widget", document);
    expect(item).not.toBeNull();

    const segments = buildTextMap(document);
    const pageText = flattenPageText(segments.map((s) => s.rawText));
    const resolved = resolveAnchor(
      pageText,
      item!.selectedTextNormalized,
      item!.prefixContextNormalized,
      item!.suffixContextNormalized,
    );

    expect(resolved.status).toBe("matched");
    // Must resolve to the "two widget" occurrence, not "one" or "three"
    const twoWidgetOffset = pageText.indexOf("two widget") + "two ".length;
    expect(resolved.offset).toBe(twoWidgetOffset);
  });

  it("keeps context empty when the selected text is unique on the page", () => {
    const { document } = installDom(`<p>Only one such phrase: xylophone.</p>`);
    const textNode = document.querySelector("p")!.firstChild as Text;
    const start = textNode.nodeValue!.indexOf("xylophone");
    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, start + "xylophone".length);

    const item = captureSelectionWithContext(range, "xylophone", document);
    expect(item).not.toBeNull();
    // When only one occurrence exists, minimizeContext returns empty strings — that is correct
    expect(item!.prefixContextNormalized).toBe("");
    expect(item!.suffixContextNormalized).toBe("");
  });
});

// ── F3: Safe cross-block range wrapping ───────────────────────────────────────

describe("Codex F3: activate() handles ranges that cross block boundaries", () => {
  it("produces at least one visible <mark> for a range spanning <p> to <blockquote>", () => {
    const { document } = installDom(`
      <div id="root">
        <p id="p1">Before alpha middle.</p>
        <blockquote id="bq1">More beta after.</blockquote>
      </div>
    `);

    const p1Text = document.getElementById("p1")!.firstChild as Text;
    const bq1Text = document.getElementById("bq1")!.firstChild as Text;

    const range = document.createRange();
    // From "middle" inside <p> to "after" inside <blockquote>
    const startOffset = p1Text.nodeValue!.indexOf("middle");
    const endOffset = bq1Text.nodeValue!.indexOf("after") + "after".length;
    range.setStart(p1Text, startOffset);
    range.setEnd(bq1Text, endOffset);

    activate(range);

    const marks = document.querySelectorAll(`mark.${HIGHLIGHT_CLASS}`);
    expect(marks.length).toBeGreaterThan(0);

    // Both elements should still exist — no parent subtree was moved
    expect(document.getElementById("p1")).not.toBeNull();
    expect(document.getElementById("bq1")).not.toBeNull();

    deactivate();
    expect(document.querySelectorAll(`mark.${HIGHLIGHT_CLASS}`).length).toBe(0);
  });

  it("wraps text nodes across nested inline elements", () => {
    const { document } = installDom(
      `<p>prefix <strong>bold</strong> middle <em>italic</em> suffix</p>`,
    );
    const p = document.querySelector("p")!;
    const range = document.createRange();
    // Cover "bold middle italic"
    const strongText = p.querySelector("strong")!.firstChild as Text;
    const emText = p.querySelector("em")!.firstChild as Text;
    range.setStart(strongText, 0);
    range.setEnd(emText, emText.length);

    activate(range);
    const marks = document.querySelectorAll(`mark.${HIGHLIGHT_CLASS}`);
    expect(marks.length).toBeGreaterThan(0);

    deactivateAllHighlights();
    expect(document.querySelectorAll(`mark.${HIGHLIGHT_CLASS}`).length).toBe(0);
  });
});

// ── F5: detectAndDecode accepts the anchor-preserving fragment shape ─────────

describe("Codex F5: detectAndDecode recognizes '<anchor>:~:h1=<b64>'", () => {
  it("decodes when the extension payload is nested behind a preserved anchor", async () => {
    const { detectAndDecode } = await import("../../src/replay/detector.js");
    const items = [makeItem("needle", "", "")];
    const enc = toUrlFragment(items, "https://example.com/doc#chapter-3");
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;

    const hash = "#" + enc.url.split("#")[1];
    // The encoder intentionally produced #<anchor>:~:h1=... — detectAndDecode
    // must recognize this shape or the entire anchor-preservation feature is dead.
    expect(hash).toContain(":~:h1=");

    const result = detectAndDecode(hash);
    expect(result.kind).toBe("decoded");
    if (result.kind !== "decoded") return;
    expect(result.items[0].selectedTextNormalized).toBe("needle");
  });

  it("still returns 'none' for a plain native anchor with no extension payload", async () => {
    const { detectAndDecode } = await import("../../src/replay/detector.js");
    expect(detectAndDecode("#section-2").kind).toBe("none");
  });

  it("returns 'decode_error' when the anchor-preserved payload is corrupted", async () => {
    const { detectAndDecode } = await import("../../src/replay/detector.js");
    expect(detectAndDecode("#section:~:h1=!!not-base64!!").kind).toBe("decode_error");
  });
});

// ── F6: Hidden content is excluded from replay text corpus ───────────────────

describe("Codex F6: hidden elements are not part of the replay corpus", () => {
  it("buildTextMap excludes text nodes inside display:none ancestors", async () => {
    const { buildTextMap } = await import("../../src/replay/text-map.js");
    const { document } = installDom(`
      <p>visible target</p>
      <div style="display:none"><p>hidden target</p></div>
    `);
    const segments = buildTextMap(document);
    const joined = segments.map((s) => s.rawText).join(" ");
    expect(joined).toContain("visible target");
    expect(joined).not.toContain("hidden target");
  });

  it("buildTextMap excludes visibility:hidden and the hidden attribute", async () => {
    const { buildTextMap } = await import("../../src/replay/text-map.js");
    const { document } = installDom(`
      <p>one visible</p>
      <p style="visibility:hidden">two invisible</p>
      <p hidden>three hidden-attr</p>
    `);
    const segments = buildTextMap(document);
    const joined = segments.map((s) => s.rawText).join(" ");
    expect(joined).toContain("one visible");
    expect(joined).not.toContain("two invisible");
    expect(joined).not.toContain("three hidden-attr");
  });

  it("resolveAnchor does not bind to duplicate text hidden off-screen", async () => {
    const { buildTextMap } = await import("../../src/replay/text-map.js");
    const { document } = installDom(`
      <div style="display:none"><span>duplicate phrase</span></div>
      <p>duplicate phrase</p>
    `);
    const segments = buildTextMap(document);
    const pageText = flattenPageText(segments.map((s) => s.rawText));

    // Only ONE occurrence should be present in the corpus — the visible one.
    const allOccurrences = (pageText.match(/duplicate phrase/g) ?? []).length;
    expect(allOccurrences).toBe(1);

    const res = resolveAnchor(pageText, "duplicate phrase", "", "");
    expect(res.status).toBe("matched");
  });
});

// ── F4: Native anchor preservation (cross-check the encoder-level tests) ──────

describe("Codex F4: toUrlFragment keeps hash-based navigation intact", () => {
  it("payload decoded from a '<anchor>:~:h1=<b64>' URL matches the original items", () => {
    const items = [makeItem("hello", "a", "b")];
    const base = "https://example.com/doc#chapter-3";

    const result = toUrlFragment(items, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.url).toContain("#chapter-3:~:h1=");

    const hash = "#" + result.url.split("#")[1];
    const decoded = decodeFromFragment(hash);
    expect(decoded).not.toBeNull();
    expect(decoded![0].selectedTextNormalized).toBe("hello");
    expect(decoded![0].prefixContextNormalized).toBe("a");
    expect(decoded![0].suffixContextNormalized).toBe("b");
  });
});

// ── F11: decode() bounds-checking on truncated payloads ─────────────────────

describe("Codex F11: decode rejects truncated payloads instead of silently slicing", () => {
  it("throws when a declared length runs past the end of the byte stream", async () => {
    const { decode } = await import("../../src/encoder/index.js");
    // Version=1, count=1, selLen=50, preLen=0, sufLen=0, then only 3 bytes of body.
    const truncated = new Uint8Array([
      0x01, // version
      0x01, // count varint = 1
      50, // selLen varint (single byte since <128)
      0, // preLen varint
      0, // sufLen varint
      65,
      66,
      67, // only 3 bytes of body instead of 50
    ]);
    expect(() => decode(truncated)).toThrow(/truncated|unexpected/i);
  });

  it("decodeFromFragment returns null (not a partial item) for such payloads", async () => {
    const { decodeFromFragment, encode } = await import("../../src/encoder/index.js");
    const good = encode([makeItem("abcdef", "", "")]);
    // Chop off the last 3 bytes of the body — declared lengths are now lying
    const truncated = good.slice(0, good.length - 3);
    const b64 = btoa(String.fromCharCode(...truncated))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const decoded = decodeFromFragment(`#h1=${b64}`);
    expect(decoded).toBeNull();
  });

  it("throws on trailing garbage after the declared fragment count", async () => {
    const { decode, encode } = await import("../../src/encoder/index.js");
    const good = encode([makeItem("needle", "", "")]);
    // Append unexpected bytes
    const withGarbage = new Uint8Array(good.length + 3);
    withGarbage.set(good, 0);
    withGarbage.set([0xff, 0xfe, 0xfd], good.length);
    expect(() => decode(withGarbage)).toThrow(/trailing|unexpected/i);
  });
});

// ── F9+F10: tab-scoped state via background router ──────────────────────────

describe("Codex F9+F10: background router persists tab-scoped state", () => {
  it("appendCapture from tab A does not leak into tab B's captures", async () => {
    // In-memory session storage stub
    const mem = new Map<string, unknown>();
    const session = {
      get: (keys: string | string[]): Promise<Record<string, unknown>> => {
        const out: Record<string, unknown> = {};
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) if (mem.has(k)) out[k] = mem.get(k);
        return Promise.resolve(out);
      },
      set: (data: Record<string, unknown>): Promise<void> => {
        for (const [k, v] of Object.entries(data)) mem.set(k, v);
        return Promise.resolve();
      },
      remove: (keys: string | string[]): Promise<void> => {
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) mem.delete(k);
        return Promise.resolve();
      },
    };
    (globalThis as { chrome?: unknown }).chrome = { storage: { session } };

    // Fresh module import so the store picks up the stub
    const router = await import("../../src/background/router.js?stub=" + Date.now());

    const broadcasts: Array<{ type: string; payload?: unknown }> = [];
    const broadcast = (m: { type: string; payload?: unknown }): void => {
      broadcasts.push(m);
    };

    // Tab A captures two items
    await router.handleFromContentScript(
      1,
      { type: "CAPTURE_APPEND", payload: { item: makeItem("A1") } },
      broadcast,
    );
    await router.handleFromContentScript(
      1,
      { type: "CAPTURE_APPEND", payload: { item: makeItem("A2") } },
      broadcast,
    );

    // Tab B captures one item
    await router.handleFromContentScript(
      2,
      { type: "CAPTURE_APPEND", payload: { item: makeItem("B1") } },
      broadcast,
    );

    // Each broadcast carries the correct tabId — panels will filter by it
    const tabATexts = broadcasts
      .filter((m) => m.type === "CAPTURE_LIST_UPDATED")
      .filter((m) => (m.payload as { tabId: number }).tabId === 1)
      .flatMap((m) => (m.payload as { items: SelectionItem[] }).items)
      .map((i) => i.selectedTextNormalized);
    const tabBTexts = broadcasts
      .filter((m) => m.type === "CAPTURE_LIST_UPDATED")
      .filter((m) => (m.payload as { tabId: number }).tabId === 2)
      .flatMap((m) => (m.payload as { items: SelectionItem[] }).items)
      .map((i) => i.selectedTextNormalized);

    // Tab A's final broadcast contains only its own captures
    expect(tabATexts).toContain("A1");
    expect(tabATexts).toContain("A2");
    expect(tabATexts).not.toContain("B1");
    // Tab B's broadcast contains only its own
    expect(tabBTexts).toContain("B1");
    expect(tabBTexts).not.toContain("A1");

    // GET_STATE for tab A returns its captures (persistence survives panel open/close)
    const stateA = await router.handleFromPanel(
      { type: "GET_STATE", payload: { tabId: 1 } },
      broadcast,
    );
    expect(stateA?.captures.map((i: SelectionItem) => i.selectedTextNormalized)).toEqual([
      "A1",
      "A2",
    ]);

    // GET_STATE for tab B returns only its captures
    const stateB = await router.handleFromPanel(
      { type: "GET_STATE", payload: { tabId: 2 } },
      broadcast,
    );
    expect(stateB?.captures.map((i: SelectionItem) => i.selectedTextNormalized)).toEqual(["B1"]);

    delete (globalThis as { chrome?: unknown }).chrome;
  });

  it("panel drops CAPTURE_LIST_UPDATED messages with a foreign tabId", async () => {
    const panel = await import("../../src/side-panel/index.js");
    panel.resetState();
    panel.setActiveTabId(42);

    panel.handleMessage({
      type: "CAPTURE_LIST_UPDATED",
      payload: { tabId: 99, items: [makeItem("other-tab-item")] },
    });

    // Foreign tab's update must NOT enter our panel state
    expect(panel.getState().capture.items).toHaveLength(0);

    // Our tab's update is accepted
    panel.handleMessage({
      type: "CAPTURE_LIST_UPDATED",
      payload: { tabId: 42, items: [makeItem("our-item")] },
    });
    expect(panel.getState().capture.items).toHaveLength(1);
    expect(panel.getState().capture.items[0].selectedTextNormalized).toBe("our-item");

    panel.setActiveTabId(null);
  });
});

// ── F12: panel requires tagged messages once bound ───────────────────────────

describe("Codex F12: bound panel drops untagged cross-tab broadcasts", () => {
  it("drops CAPTURE_LIST_UPDATED with no tabId on the payload", async () => {
    const panel = await import("../../src/side-panel/index.js");
    panel.resetState();
    panel.setActiveTabId(7);

    // Simulate a raw content-script broadcast that hit the panel directly
    // (chrome.runtime.sendMessage fans out to all extension pages). Because
    // it has no tabId tag, the bound panel must refuse to apply it.
    panel.handleMessage({
      type: "CAPTURE_LIST_UPDATED",
      payload: { items: [makeItem("stray")] },
    });
    expect(panel.getState().capture.items).toHaveLength(0);

    // A properly-tagged broadcast from the background router still works.
    panel.handleMessage({
      type: "CAPTURE_LIST_UPDATED",
      payload: { tabId: 7, items: [makeItem("legit")] },
    });
    expect(panel.getState().capture.items).toHaveLength(1);
  });

  it("drops untagged STORE_SELECTION status toasts", async () => {
    const panel = await import("../../src/side-panel/index.js");
    panel.resetState();
    panel.setActiveTabId(7);

    panel.handleMessage({
      type: "STORE_SELECTION",
      payload: { status: "ok" }, // no tabId — from direct content-script fanout
    });
    expect(panel.getState().capture.statusMessage).toBe("");

    panel.handleMessage({
      type: "STORE_SELECTION",
      payload: { status: "ok", tabId: 7 }, // from background re-broadcast
    });
    expect(panel.getState().capture.statusMessage).toBe("Selection stored");
  });
});

// ── F14: strict base64url shape validation ──────────────────────────────────

describe("Codex F14: base64url decoder rejects impossible shapes", () => {
  it("throws on len % 4 === 1 (cannot be produced by any valid encoder)", async () => {
    const { decodeBase64Url } = await import("../../src/encoder/base64.js");
    expect(() => decodeBase64Url("A")).toThrow(/length|impossible/i);
    expect(() => decodeBase64Url("AAAAA")).toThrow(/length|impossible/i);
  });

  it("throws on non-canonical trailing bits when len % 4 === 2", async () => {
    const { decodeBase64Url } = await import("../../src/encoder/base64.js");
    // "AB" encodes 12 bits: the last 4 bits must be zero. "A" = 0, "B" = 1.
    // AB → 000000 000001 → the low nibble of the second char (0001) is non-zero → invalid.
    expect(() => decodeBase64Url("AB")).toThrow(/canonical|trailing/i);
  });

  it("throws on non-canonical trailing bits when len % 4 === 3", async () => {
    const { decodeBase64Url } = await import("../../src/encoder/base64.js");
    // "AAB" — last char "B" = 1, low 2 bits = 01 → non-zero → invalid.
    expect(() => decodeBase64Url("AAB")).toThrow(/canonical|trailing/i);
  });

  it("still round-trips every well-formed payload our encoder produces", async () => {
    const { encodeBase64Url, decodeBase64Url } = await import("../../src/encoder/base64.js");
    for (let n = 0; n < 12; n++) {
      const bytes = new Uint8Array(n);
      for (let i = 0; i < n; i++) bytes[i] = (i * 37) & 0xff;
      const round = decodeBase64Url(encodeBase64Url(bytes));
      expect(Array.from(round)).toEqual(Array.from(bytes));
    }
  });

  it("corrupted fragment with bad shape is caught before decode() runs", async () => {
    const { decodeFromFragment } = await import("../../src/encoder/index.js");
    // A fragment of length n*4+1 cannot be our output — must surface as decode_error.
    expect(decodeFromFragment("#h1=A")).toBeNull();
  });
});

// ── F15: keyboard capture survives with no panel listener ────────────────────

describe("Codex F15: router persists captures even with no panel listener", () => {
  it("appendCapture writes through to chrome.storage.session and survives a GET_STATE later", async () => {
    const mem = new Map<string, unknown>();
    const session = {
      get: (keys: string | string[]): Promise<Record<string, unknown>> => {
        const arr = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const k of arr) if (mem.has(k)) out[k] = mem.get(k);
        return Promise.resolve(out);
      },
      set: (data: Record<string, unknown>): Promise<void> => {
        for (const [k, v] of Object.entries(data)) mem.set(k, v);
        return Promise.resolve();
      },
      remove: (keys: string | string[]): Promise<void> => {
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) mem.delete(k);
        return Promise.resolve();
      },
    };
    (globalThis as { chrome?: unknown }).chrome = { storage: { session } };

    const router = await import("../../src/background/router.js?f15=" + Date.now());

    // Simulate: user presses keyboard shortcut → content script → background.
    // There is NO panel listener. `broadcast` is called but nobody acts on it.
    const broadcastSpy: unknown[] = [];
    const broadcast = (m: unknown): void => {
      broadcastSpy.push(m);
    };

    await router.handleFromContentScript(
      42,
      { type: "CAPTURE_APPEND", payload: { item: makeItem("keyboard-only") } },
      broadcast,
    );

    // Storage holds the capture even though no panel ever received the broadcast.
    expect(mem.has("captures_42")).toBe(true);

    // Panel opens later and asks for state.
    const state = await router.handleFromPanel(
      { type: "GET_STATE", payload: { tabId: 42 } },
      broadcast,
    );
    expect(state?.captures.map((i: SelectionItem) => i.selectedTextNormalized)).toEqual([
      "keyboard-only",
    ]);

    delete (globalThis as { chrome?: unknown }).chrome;
  });
});

// ── F16: Firefox fallback to storage.local when storage.session is missing ───

describe("Codex F16: tab-store falls back to storage.local on Firefox 112–114", () => {
  it("uses storage.local when storage.session is not available", async () => {
    const sessionBackend = new Map<string, unknown>();
    const localBackend = new Map<string, unknown>();
    const makeArea = (store: Map<string, unknown>) => ({
      get: (keys: string | string[]): Promise<Record<string, unknown>> => {
        const arr = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const k of arr) if (store.has(k)) out[k] = store.get(k);
        return Promise.resolve(out);
      },
      set: (data: Record<string, unknown>): Promise<void> => {
        for (const [k, v] of Object.entries(data)) store.set(k, v);
        return Promise.resolve();
      },
      remove: (keys: string | string[]): Promise<void> => {
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) store.delete(k);
        return Promise.resolve();
      },
    });

    // Only storage.local — simulate Firefox 112–114
    (globalThis as { chrome?: unknown }).chrome = {
      storage: { local: makeArea(localBackend) },
    };
    const storeLocal = await import("../../src/background/tab-store.js?ff=" + Date.now());
    expect(storeLocal.isPersistentBackend()).toBe(true);
    await storeLocal.appendCapture(3, makeItem("ff-item"));
    expect(localBackend.has("captures_3")).toBe(true);
    expect(sessionBackend.size).toBe(0);

    // Both session and local available — prefers session
    (globalThis as { chrome?: unknown }).chrome = {
      storage: { session: makeArea(sessionBackend), local: makeArea(localBackend) },
    };
    const storeBoth = await import("../../src/background/tab-store.js?both=" + Date.now());
    expect(storeBoth.isPersistentBackend()).toBe(false);
    await storeBoth.appendCapture(4, makeItem("chrome-item"));
    expect(sessionBackend.has("captures_4")).toBe(true);
    expect(localBackend.has("captures_4")).toBe(false);

    // No storage at all — fails closed, returns [] and silently no-ops
    (globalThis as { chrome?: unknown }).chrome = {};
    const storeNone = await import("../../src/background/tab-store.js?none=" + Date.now());
    await expect(storeNone.getCaptures(5)).resolves.toEqual([]);

    delete (globalThis as { chrome?: unknown }).chrome;
  });
});

// ── F17: clearTab purges captures + replay snapshot on tab close ─────────────

describe("Codex F17: clearTab removes both captures and replay snapshot", () => {
  it("removes exactly the keys for the closed tab and leaves others intact", async () => {
    const backend = new Map<string, unknown>();
    const area = {
      get: (keys: string | string[]): Promise<Record<string, unknown>> => {
        const arr = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const k of arr) if (backend.has(k)) out[k] = backend.get(k);
        return Promise.resolve(out);
      },
      set: (data: Record<string, unknown>): Promise<void> => {
        for (const [k, v] of Object.entries(data)) backend.set(k, v);
        return Promise.resolve();
      },
      remove: (keys: string | string[]): Promise<void> => {
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) backend.delete(k);
        return Promise.resolve();
      },
    };
    (globalThis as { chrome?: unknown }).chrome = { storage: { session: area } };

    const store = await import("../../src/background/tab-store.js?clear=" + Date.now());

    await store.appendCapture(10, makeItem("ten-1"));
    await store.appendCapture(10, makeItem("ten-2"));
    await store.setReplaySnapshot(10, { type: "REPLAY_SEQUENCE_READY" });

    await store.appendCapture(20, makeItem("twenty-1"));
    await store.setReplaySnapshot(20, { type: "REPLAY_DECODE_FAILED" });

    // Closing tab 10 drops its entries, preserves tab 20's
    await store.clearTab(10);

    expect(backend.has("captures_10")).toBe(false);
    expect(backend.has("replay_10")).toBe(false);
    expect(backend.has("captures_20")).toBe(true);
    expect(backend.has("replay_20")).toBe(true);

    const preserved = await store.getCaptures(20);
    expect(preserved).toHaveLength(1);
    expect(preserved[0].selectedTextNormalized).toBe("twenty-1");

    delete (globalThis as { chrome?: unknown }).chrome;
  });
});

// ── F17b: storage.local fallback is purged at browser startup ─────────────────

describe("Codex F17b: clearPersistentOnStartup drops stale cross-restart state", () => {
  const makeArea = (store: Map<string, unknown>) => ({
    get: (keys: string | string[] | null): Promise<Record<string, unknown>> => {
      const out: Record<string, unknown> = {};
      if (keys === null) {
        for (const [k, v] of store) out[k] = v;
        return Promise.resolve(out);
      }
      const arr = Array.isArray(keys) ? keys : [keys];
      for (const k of arr) if (store.has(k)) out[k] = store.get(k);
      return Promise.resolve(out);
    },
    set: (data: Record<string, unknown>): Promise<void> => {
      for (const [k, v] of Object.entries(data)) store.set(k, v);
      return Promise.resolve();
    },
    remove: (keys: string | string[]): Promise<void> => {
      const arr = Array.isArray(keys) ? keys : [keys];
      for (const k of arr) store.delete(k);
      return Promise.resolve();
    },
  });

  it("purges capture/replay keys (and only those) from storage.local on startup", async () => {
    const localBackend = new Map<string, unknown>();
    // Simulate state that survived a previous session plus an unrelated key.
    localBackend.set("captures_7", [makeItem("stale")]);
    localBackend.set("replay_7", { type: "REPLAY_SEQUENCE_READY" });
    localBackend.set("unrelated_pref", { theme: "dark" });

    (globalThis as { chrome?: unknown }).chrome = {
      storage: { local: makeArea(localBackend) },
    };
    const store = await import("../../src/background/tab-store.js?startup=" + Date.now());
    expect(store.isPersistentBackend()).toBe(true);

    await store.clearPersistentOnStartup();

    expect(localBackend.has("captures_7")).toBe(false);
    expect(localBackend.has("replay_7")).toBe(false);
    // Non-extension keys are left untouched.
    expect(localBackend.has("unrelated_pref")).toBe(true);

    delete (globalThis as { chrome?: unknown }).chrome;
  });

  it("is a no-op on the ephemeral session backend (does not touch state)", async () => {
    const sessionBackend = new Map<string, unknown>();
    sessionBackend.set("captures_1", [makeItem("active")]);

    (globalThis as { chrome?: unknown }).chrome = {
      storage: { session: makeArea(sessionBackend) },
    };
    const store = await import("../../src/background/tab-store.js?startup-noop=" + Date.now());
    expect(store.isPersistentBackend()).toBe(false);

    await store.clearPersistentOnStartup();

    // Session storage is cleared by the browser on restart; we must not wipe it
    // ourselves, since onStartup can coincide with a still-live session.
    expect(sessionBackend.has("captures_1")).toBe(true);

    delete (globalThis as { chrome?: unknown }).chrome;
  });
});

// ── F2: Late-opening panel replay state handshake ─────────────────────────────

describe("Codex F2: content-script caches replay snapshot for late panels", () => {
  it("caches per-load snapshot types so a later GET_REPLAY_STATE handshake can replay them", async () => {
    const mod = await import("../../src/content-script/index.js");

    // No extension fragment — cache resets to null
    installDom(`<p>placeholder</p>`);
    mod.runReplayDetection("");
    expect(mod.getCachedReplaySnapshot()).toBeNull();

    // Invalid extension fragment — cache holds a decode-error snapshot
    installDom(`<p>placeholder</p>`);
    mod.runReplayDetection("#h1=!!!invalid!!!");
    {
      const snap = mod.getCachedReplaySnapshot();
      expect(snap).not.toBeNull();
      expect(snap!.type).toBe("REPLAY_DECODE_FAILED");
    }

    // Valid fragment whose text exists on the page — cache holds a sequence-ready snapshot
    const items = [makeItem("findme", "", "")];
    const encResult = toUrlFragment(items, "https://example.com/page");
    expect(encResult.ok).toBe(true);
    if (!encResult.ok) return;
    const hash = "#" + encResult.url.split("#")[1];
    installDom(`<p>Before findme After.</p>`);
    mod.runReplayDetection(hash);
    {
      const snap = mod.getCachedReplaySnapshot();
      expect(snap).not.toBeNull();
      expect(snap!.type).toBe("REPLAY_SEQUENCE_READY");
      const payload = snap!.payload as { matched: number; total: number };
      expect(payload.matched).toBe(1);
      expect(payload.total).toBe(1);
    }

    // Navigating to a page without our fragment — cache clears again so a new
    // GET_REPLAY_STATE call does not replay stale data from the prior page
    installDom(`<p>no fragment here</p>`);
    mod.runReplayDetection("");
    expect(mod.getCachedReplaySnapshot()).toBeNull();
  });
});

// ── F19: Chromium/Brave side-panel capture survives focus loss ──────────────

describe("Codex F19: capture uses cached in-page selection after panel focus steals live selection", () => {
  it("captures the last non-empty selection when document focus is lost before STORE_SELECTION runs", async () => {
    const { document, window } = installDom(`<p id="p1">Alpha Beta Gamma</p>`);

    const sent: SelectionItem[] = [];
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        sendMessage: (msg: { type: string; payload?: unknown }) => {
          if (msg.type === "CAPTURE_APPEND") {
            sent.push((msg.payload as { item: SelectionItem }).item);
          }
          return Promise.resolve();
        },
        onMessage: { addListener: () => {} },
      },
    };

    const mod = await import("../../src/content-script/index.js?f19=" + Date.now());

    const textNode = document.getElementById("p1")!.firstChild as Text;
    const start = textNode.nodeValue!.indexOf("Beta");
    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, start + "Beta".length);

    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new window.Event("selectionchange"));

    Object.defineProperty(document, "hasFocus", {
      configurable: true,
      value: () => false,
    });
    sel.removeAllRanges();

    mod.captureAndSend();

    expect(sent).toHaveLength(1);
    expect(sent[0].selectedTextNormalized).toBe("Beta");
    expect(window.getSelection()!.toString()).toBe("");

    delete (globalThis as { chrome?: unknown }).chrome;
  });
});
