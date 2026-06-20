/**
 * Regression: a selection that crosses an inline boundary where two text nodes
 * render visually adjacent WITHOUT whitespace (e.g. a link "Ona" immediately
 * followed by screen-reader text "(opens in a new window)") must round-trip.
 *
 * Root cause this pins: capture used to store window.getSelection().toString(),
 * which glues "Ona" + "opens in a new window" into "Onaopens in a new window".
 * Replay searches flattenPageText, which joins adjacent text nodes with a space
 * ("Ona opens in a new window"). The glued form never matched, so replay
 * resolved 0 items and presentation mode never armed. Capture now derives the
 * selected text from the same flattened page text, so the two agree.
 *
 * Reproduces the live failure observed on
 * https://openai.com/index/openai-to-acquire-ona/ (the "acquire Ona(opens…)"
 * opening paragraph).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { Window } from "happy-dom";

import { captureSelectionWithContext } from "../../src/selection-capture/orchestrate.js";
import { resetCaptureCounter } from "../../src/selection-capture/index.js";
import { resolveAnchor } from "../../src/resolver/index.js";
import { flattenPageText, normalize } from "../../src/normalizer/index.js";
import { buildTextMap } from "../../src/replay/text-map.js";
import { toUrlFragment, decodeFromFragment } from "../../src/encoder/index.js";

function installDom(html: string): Document {
  const window = new Window();
  (globalThis as { window?: unknown }).window = window;
  (globalThis as { document?: unknown }).document = window.document;
  (globalThis as { Range?: unknown }).Range = (window as unknown as { Range: typeof Range }).Range;
  (globalThis as { NodeFilter?: unknown }).NodeFilter = (
    window as unknown as { NodeFilter: typeof NodeFilter }
  ).NodeFilter;
  window.document.body.innerHTML = html;
  return window.document as unknown as Document;
}

// <a>Ona<span>opens in a new window</span></a> — the link text and the sr-only
// span are adjacent text nodes with NO whitespace between them.
const HTML = `<p id="t">Today we will acquire <a href="#">Ona<span>opens in a new window</span></a> bringing cloud tech to all.</p>`;

describe("inline-boundary capture (link text abutting following text)", () => {
  beforeEach(() => resetCaptureCounter());

  it("flattened page text separates the abutting nodes with a space", () => {
    const document = installDom(HTML);
    const pageText = flattenPageText(buildTextMap(document).map((s) => s.rawText));
    expect(pageText.includes("Ona opens in a new window")).toBe(true);
    expect(pageText.includes("Onaopens")).toBe(false);
  });

  it("stores the page-derived form, not the glued selection string", () => {
    const document = installDom(HTML);
    const p = document.getElementById("t")!;
    const lead = p.childNodes[0] as Text; // "Today we will acquire "
    const trail = p.childNodes[2] as Text; // " bringing cloud tech to all."

    const range = document.createRange();
    range.setStart(lead, lead.data.indexOf("Today"));
    range.setEnd(trail, trail.data.indexOf("tech") + "tech".length);

    // The buggy raw selection string (what getSelection().toString() returns):
    const gluedRaw = "Today we will acquire Onaopens in a new window bringing cloud tech";
    expect(normalize(gluedRaw).includes("Onaopens")).toBe(true);

    const item = captureSelectionWithContext(range, gluedRaw, document);
    expect(item).not.toBeNull();
    // Stored text uses the spaced, page-consistent form:
    expect(item!.selectedTextNormalized.includes("Ona opens in a new window")).toBe(true);
    expect(item!.selectedTextNormalized.includes("Onaopens")).toBe(false);
  });

  it("the captured item resolves against the same page (matched, not skipped)", () => {
    const document = installDom(HTML);
    const p = document.getElementById("t")!;
    const lead = p.childNodes[0] as Text;
    const trail = p.childNodes[2] as Text;

    const range = document.createRange();
    range.setStart(lead, lead.data.indexOf("Today"));
    range.setEnd(trail, trail.data.indexOf("tech") + "tech".length);

    const item = captureSelectionWithContext(
      range,
      "Today we will acquire Onaopens in a new window bringing cloud tech",
      document,
    );

    const pageText = flattenPageText(buildTextMap(document).map((s) => s.rawText));
    const resolved = resolveAnchor(
      pageText,
      item!.selectedTextNormalized,
      item!.prefixContextNormalized,
      item!.suffixContextNormalized,
    );
    expect(resolved.status).toBe("matched");
  });

  it("survives the full encode -> decode -> resolve pipeline", () => {
    const document = installDom(HTML);
    const p = document.getElementById("t")!;
    const lead = p.childNodes[0] as Text;
    const trail = p.childNodes[2] as Text;

    const range = document.createRange();
    range.setStart(lead, lead.data.indexOf("Today"));
    range.setEnd(trail, trail.data.indexOf("tech") + "tech".length);

    const item = captureSelectionWithContext(range, "ignored glued raw", document)!;

    const result = toUrlFragment([item], "https://example.com/article");
    expect(result.ok).toBe(true);

    const decoded = decodeFromFragment(new URL(result.ok ? result.url : "").hash)!;
    expect(decoded).not.toBeNull();

    const pageText = flattenPageText(buildTextMap(document).map((s) => s.rawText));
    const resolved = resolveAnchor(
      pageText,
      decoded[0].selectedTextNormalized,
      decoded[0].prefixContextNormalized,
      decoded[0].suffixContextNormalized,
    );
    expect(resolved.status).toBe("matched");
  });
});
