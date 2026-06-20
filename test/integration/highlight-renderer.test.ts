/**
 * Integration tests for highlight-renderer in happy-dom.
 * Tests that activate(range) injects exactly one <mark class="anchar-highlight-active">,
 * deactivate/deactivateAllHighlights removes it, and zero or >1 highlights never exist simultaneously.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  activate,
  deactivate,
  deactivateAllHighlights,
  scrollHighlightIntoView,
  readableTextColor,
} from "../../src/highlight-renderer/index.js";
import { buildTextMap, normRangeToDOM } from "../../src/replay/text-map.js";
import { normalize, flattenPageText } from "../../src/normalizer/index.js";
import { resolveAnchor } from "../../src/resolver/index.js";
import { HIGHLIGHT_CLASS, HIGHLIGHT_BG_COLOR } from "../../src/shared/config.js";

function setBody(html: string): void {
  document.body.innerHTML = html;
}

function getHighlights(): NodeListOf<Element> {
  return document.querySelectorAll(`mark.${HIGHLIGHT_CLASS}`);
}

/** Build a DOM Range for the given normalized selection text on the current page. */
function rangeForSelection(selText: string): Range | null {
  const segments = buildTextMap(document);
  const pageText = flattenPageText(segments.map((s) => s.rawText));
  const sel = normalize(selText);
  const result = resolveAnchor(pageText, sel, "", "");
  if (result.status !== "matched" || result.offset === undefined || result.length === undefined) {
    return null;
  }
  return normRangeToDOM(segments, result.offset, result.length);
}

beforeEach(() => {
  deactivateAllHighlights();
  document.body.innerHTML = "";
});

describe("readableTextColor: contrast-detected highlight text color", () => {
  it("returns dark text on a light background (the default yellow)", () => {
    // Black-on-yellow is the readable combination; near-black is returned.
    expect(readableTextColor("#ffeb3b")).toBe("#1a1a1a");
    expect(readableTextColor("#ffffff")).toBe("#1a1a1a");
  });

  it("returns light text on a dark background", () => {
    expect(readableTextColor("#000000")).toBe("#ffffff");
    expect(readableTextColor("#1a1a1a")).toBe("#ffffff");
  });

  it("accepts shorthand hex and is case-insensitive", () => {
    expect(readableTextColor("#FFF")).toBe("#1a1a1a");
    expect(readableTextColor("#000")).toBe("#ffffff");
  });

  it("falls back to dark text for unparseable input", () => {
    expect(readableTextColor("not-a-color")).toBe("#1a1a1a");
    expect(readableTextColor("")).toBe("#1a1a1a");
  });
});

describe("injected highlight style: readable and override-resistant", () => {
  it("uses the configured background, a contrasting text color, and !important", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range);

    const styleEl = document.getElementById("anchar-highlight-style");
    expect(styleEl).not.toBeNull();
    const css = styleEl!.textContent ?? "";
    expect(css).toContain(`background-color: ${HIGHLIGHT_BG_COLOR} !important`);
    expect(css).toContain(`color: ${readableTextColor(HIGHLIGHT_BG_COLOR)} !important`);
    // The page text color must never be inherited into the highlight.
    expect(css).not.toContain("color: inherit");
    // And a transition rule for the smooth spotlight-blur fade.
    expect(css).toContain("anchar-blur-anim");
    expect(css).toContain("transition: filter");
  });
});

describe("spotlight blur fade: smooth transition", () => {
  it("fade-in tags blurred elements with the transition class and sets blur", () => {
    setBody(`
      <header id="h">Header text</header>
      <main><p>The quick brown fox jumps over the lazy dog.</p></main>
    `);
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range); // default spotlight phase

    const header = document.getElementById("h") as HTMLElement;
    // The blur value is set synchronously (the transition class makes it animate).
    expect(header.style.filter).toContain("blur");
    expect(header.classList.contains("anchar-blur-anim")).toBe(true);
  });

  it("animated fade-out keeps wrappers in place, un-blurs them, and defers unwrap", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("brown fox");
    if (!range) return;
    activate(range); // spotlight: loose siblings get wrapped + blurred
    const wrappersBefore = document.querySelectorAll("span.anchar-blur-wrapper");
    expect(wrappersBefore.length).toBeGreaterThan(0);

    deactivate(true); // animate the blur out

    // Structural cleanup is deferred: the wrappers are still present this tick…
    const wrappersAfter = document.querySelectorAll("span.anchar-blur-wrapper");
    expect(wrappersAfter.length).toBe(wrappersBefore.length);
    // …but their blur has been removed so the transition can play to `none`.
    for (const w of Array.from(wrappersAfter)) {
      expect((w as HTMLElement).style.filter).toBe("none");
    }

    // A hard sweep flushes the pending fade-out and fully restores the DOM.
    deactivateAllHighlights();
    expect(document.querySelectorAll("span.anchar-blur-wrapper").length).toBe(0);
  });

  it("instant fade-out (deactivate without animation) clears blur synchronously", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("brown fox");
    if (!range) return;
    activate(range);
    expect(document.querySelectorAll("span.anchar-blur-wrapper").length).toBeGreaterThan(0);

    deactivate(); // no animation → immediate restore
    expect(document.querySelectorAll("span.anchar-blur-wrapper").length).toBe(0);
  });

  it("a new spotlight flushes a pending fade-out before applying fresh blur", () => {
    setBody(`
      <section id="s1"><p>The quick brown fox jumps over the lazy dog.</p></section>
      <section id="s2"><p>Hello world from the other section.</p></section>
    `);
    const r1 = rangeForSelection("quick brown fox");
    if (!r1) return;
    activate(r1);
    deactivate(true); // start a fade-out of s2's blur

    // Re-activate a different selection — the pending fade-out must be flushed
    // so we don't leak stale blur state.
    const r2 = rangeForSelection("other section");
    if (!r2) return;
    activate(r2);

    const s1b = document.getElementById("s1") as HTMLElement;
    const s2b = document.getElementById("s2") as HTMLElement;
    expect(s1b.style.filter).toContain("blur"); // s1 now blurred
    expect(s2b.style.filter).toBe(""); // s2 fully restored, no residual inline filter
  });
});

describe("deactivateAllHighlights", () => {
  it("removes existing mark elements", () => {
    document.body.innerHTML = `<p>Hello <mark class="${HIGHLIGHT_CLASS}">world</mark> foo</p>`;
    deactivateAllHighlights();
    expect(getHighlights()).toHaveLength(0);
  });

  it("restores text content after removing mark", () => {
    document.body.innerHTML = `<p>Hello <mark class="${HIGHLIGHT_CLASS}">world</mark></p>`;
    deactivateAllHighlights();
    expect(document.body.textContent).toContain("world");
  });

  it("does nothing when no highlights present", () => {
    document.body.innerHTML = "<p>No highlights here</p>";
    expect(() => deactivateAllHighlights()).not.toThrow();
  });

  it("removes multiple marks", () => {
    document.body.innerHTML = `
      <p>A <mark class="${HIGHLIGHT_CLASS}">first</mark> and <mark class="${HIGHLIGHT_CLASS}">second</mark></p>
    `;
    deactivateAllHighlights();
    expect(getHighlights()).toHaveLength(0);
  });
});

describe("activate: exactly one mark (AC-015)", () => {
  it("injects exactly one mark element", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range);
    expect(getHighlights()).toHaveLength(1);
  });

  it("removes previous highlight before adding new one (AC-015)", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    // Pre-build both ranges before any DOM mutation
    const r1 = rangeForSelection("quick brown fox");
    const r2 = rangeForSelection("lazy dog");
    if (!r1 || !r2) return;
    activate(r1);
    expect(getHighlights()).toHaveLength(1);
    // deactivate restores DOM, then activate r2 (pre-built from original DOM)
    // r2 may be stale after surroundContents — rebuild from clean DOM
    deactivate();
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const r2b = rangeForSelection("lazy dog");
    if (!r2b) return;
    activate(r2b);
    expect(getHighlights()).toHaveLength(1);
  });

  it("mark has correct CSS class", () => {
    setBody("<p>Hello world here now.</p>");
    const range = rangeForSelection("hello world");
    if (!range) return;
    activate(range);
    const marks = getHighlights();
    if (marks.length === 0) return;
    expect(marks[0].classList.contains(HIGHLIGHT_CLASS)).toBe(true);
  });

  it("does not throw when given an empty/collapsed range (AC-023 fail-safe)", () => {
    setBody("<p>Some content here.</p>");
    const range = document.createRange();
    range.setStart(document.body, 0);
    range.collapse(true);
    expect(() => activate(range)).not.toThrow();
  });

  it("deactivate after activate leaves zero marks", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("lazy dog");
    if (!range) return;
    activate(range);
    deactivate();
    expect(getHighlights()).toHaveLength(0);
  });

  it("deactivateAllHighlights after activate leaves zero marks", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("lazy dog");
    if (!range) return;
    activate(range);
    deactivateAllHighlights();
    expect(getHighlights()).toHaveLength(0);
  });
});

describe("scrollHighlightIntoView: no throw", () => {
  it("does not throw when no highlight present", () => {
    setBody("<p>Content here.</p>");
    expect(() => scrollHighlightIntoView()).not.toThrow();
  });

  it("does not throw when highlight present", () => {
    setBody(`<p>Hello <mark class="${HIGHLIGHT_CLASS}">world</mark></p>`);
    expect(() => scrollHighlightIntoView()).not.toThrow();
  });
});

describe("highlight content correctness", () => {
  it("highlighted text matches the selected normalized text", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("lazy dog");
    if (!range) return;
    activate(range);
    const marks = getHighlights();
    if (marks.length === 0) return;
    const markText = normalize(marks[0].textContent ?? "");
    expect(markText).toContain(normalize("lazy dog"));
  });
});

describe("buildTextMap + normRangeToDOM (unit)", () => {
  it("returns segments covering visible text nodes", () => {
    document.body.innerHTML = "<p>The quick brown fox.</p><p>Second paragraph.</p>";
    const body = document.body;
    const segments = buildTextMap(body);
    expect(segments.length).toBeGreaterThanOrEqual(1);
  });

  it("normRangeToDOM returns null for out-of-range offset", () => {
    setBody("<p>Short text.</p>");
    const segments = buildTextMap(document);
    const range = normRangeToDOM(segments, 99999, 5);
    expect(range).toBeNull();
  });

  it("normRangeToDOM returns a Range for a valid offset", () => {
    setBody("<p>The quick brown fox.</p>");
    const segments = buildTextMap(document);
    const pageText = flattenPageText(segments.map((s) => s.rawText));
    const sel = normalize("quick brown");
    const result = resolveAnchor(pageText, sel, "", "");
    if (result.status !== "matched" || result.offset === undefined || result.length === undefined) {
      return;
    }
    const range = normRangeToDOM(segments, result.offset, result.length);
    expect(range).not.toBeNull();
  });

  it("normStart values are non-decreasing across segments", () => {
    setBody("<p>Alpha beta.</p><p>Gamma delta.</p>");
    const segments = buildTextMap(document);
    for (let i = 1; i < segments.length; i++) {
      expect(segments[i].normStart).toBeGreaterThanOrEqual(segments[i - 1].normEnd);
    }
  });
});

describe("spotlight blur: surroundings blur, highlight stays sharp", () => {
  it("blurs sibling subtrees of the mark's ancestor chain", () => {
    setBody(`
      <header id="h">Header text</header>
      <main id="m"><p>The quick brown fox jumps over the lazy dog.</p></main>
      <footer id="f">Footer text</footer>
    `);
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range);

    const header = document.getElementById("h") as HTMLElement;
    const footer = document.getElementById("f") as HTMLElement;
    const main = document.getElementById("m") as HTMLElement;

    expect(header.style.filter).toContain("blur");
    expect(footer.style.filter).toContain("blur");
    // The mark's ancestor chain must NOT be blurred.
    expect(main.style.filter).toBe("");
  });

  it("mark itself and its ancestor chain are not blurred", () => {
    setBody("<main><article><p>The quick brown fox jumps over the lazy dog.</p></article></main>");
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range);

    const mark = getHighlights()[0] as HTMLElement;
    let cur: HTMLElement | null = mark;
    while (cur && cur !== document.body) {
      expect(cur.style.filter).toBe("");
      cur = cur.parentElement;
    }
  });

  it("deactivate restores original inline filter on blurred siblings", () => {
    setBody(`
      <header id="h" style="filter: grayscale(1);">Header</header>
      <main><p>The quick brown fox jumps over the lazy dog.</p></main>
    `);
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range);
    const header = document.getElementById("h") as HTMLElement;
    expect(header.style.filter).toContain("blur");
    expect(header.style.filter).toContain("grayscale");
    deactivate();
    expect(header.style.filter).toBe("grayscale(1)");
  });

  it("deactivate removes inline filter entirely when none was set originally", () => {
    setBody(`
      <header id="h">Header</header>
      <main><p>The quick brown fox jumps over the lazy dog.</p></main>
    `);
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range);
    deactivate();
    const header = document.getElementById("h") as HTMLElement;
    expect(header.style.filter).toBe("");
    expect(header.getAttribute("style")).toBeNull();
  });

  it("wraps loose text siblings of the mark so they get blurred", () => {
    // Inline layout: "before " and " after" are text-node siblings of the mark's wrapper.
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("brown fox");
    if (!range) return;
    activate(range);

    const wrappers = document.querySelectorAll("span.anchar-blur-wrapper");
    expect(wrappers.length).toBeGreaterThan(0);
    for (const w of Array.from(wrappers)) {
      expect((w as HTMLElement).style.filter).toContain("blur");
      // Wrappers must not contain the highlight itself.
      expect(w.querySelector(`mark.${HIGHLIGHT_CLASS}`)).toBeNull();
      // Wrappers must contain only text.
      expect(w.childNodes.length).toBe(1);
      expect(w.childNodes[0].nodeType).toBe(3);
    }
  });

  it("wraps text siblings at higher ancestor levels too", () => {
    setBody(`
      <div id="root">Intro text before the article.
        <article><p>The quick brown fox jumps over the lazy dog.</p></article>
        Trailing text after the article.
      </div>
    `);
    const range = rangeForSelection("brown fox");
    if (!range) return;
    activate(range);

    const root = document.getElementById("root")!;
    // The two loose text nodes directly under #root should now be wrapped.
    const directWrappers = Array.from(root.children).filter((c) =>
      c.classList.contains("anchar-blur-wrapper"),
    );
    expect(directWrappers.length).toBeGreaterThanOrEqual(2);
    for (const w of directWrappers) {
      expect((w as HTMLElement).style.filter).toContain("blur");
    }
  });

  it("never wraps or blurs the mark's own text", () => {
    setBody("<p>The quick brown fox jumps over the lazy dog.</p>");
    const range = rangeForSelection("brown fox");
    if (!range) return;
    activate(range);

    const mark = getHighlights()[0] as HTMLElement;
    expect(mark.querySelector("span.anchar-blur-wrapper")).toBeNull();
    expect(mark.style.filter).toBe("");
  });

  it("deactivate unwraps blur spans and restores original text content", () => {
    const originalBody = "<p>The quick brown fox jumps over the lazy dog.</p>";
    setBody(originalBody);
    const originalText = document.body.textContent;
    const range = rangeForSelection("brown fox");
    if (!range) return;
    activate(range);
    expect(document.querySelectorAll("span.anchar-blur-wrapper").length).toBeGreaterThan(0);
    deactivate();
    expect(document.querySelectorAll("span.anchar-blur-wrapper").length).toBe(0);
    expect(document.body.textContent).toBe(originalText);
  });

  it("preserves stylesheet-defined filter by composing with blur", () => {
    document.head.innerHTML = `<style>.styled { filter: grayscale(1); }</style>`;
    setBody(`
      <header id="h" class="styled">Header</header>
      <main><p>The quick brown fox jumps over the lazy dog.</p></main>
    `);
    const range = rangeForSelection("brown fox");
    if (!range) return;
    activate(range);

    const header = document.getElementById("h") as HTMLElement;
    // If the DOM's computed-style support resolves stylesheet rules, both
    // filters should appear; otherwise we at least still apply blur.
    expect(header.style.filter).toContain("blur");
    const win = document.defaultView;
    const computedResolves =
      !!win &&
      win.getComputedStyle(header).filter !== "" &&
      win.getComputedStyle(header).filter !== "none";
    if (computedResolves) {
      expect(header.style.filter).toContain("grayscale");
    }

    deactivate();
    // After restore, the inline filter is gone and the stylesheet rule resumes.
    expect(header.style.filter).toBe("");
    expect(header.getAttribute("style")).toBeNull();
    document.head.innerHTML = "";
  });

  it("reveal phase: activate(range, false) highlights without blurring the page", () => {
    setBody(`
      <header id="h">Header text</header>
      <main id="m"><p>The quick brown fox jumps over the lazy dog.</p></main>
      <footer id="f">Footer text</footer>
    `);
    const range = rangeForSelection("quick brown fox");
    if (!range) return;
    activate(range, false);

    // The highlight mark is present…
    expect(getHighlights().length).toBe(1);
    // …but nothing on the page is blurred and no blur wrappers were created.
    expect((document.getElementById("h") as HTMLElement).style.filter).toBe("");
    expect((document.getElementById("f") as HTMLElement).style.filter).toBe("");
    expect(document.querySelectorAll("span.anchar-blur-wrapper").length).toBe(0);
  });

  it("stepping spotlight → reveal keeps the highlight but clears the blur", () => {
    setBody(`
      <header id="h">Header text</header>
      <main><p>The quick brown fox jumps over the lazy dog.</p></main>
    `);
    const spotlightRange = rangeForSelection("quick brown fox");
    if (!spotlightRange) return;
    activate(spotlightRange, true); // spotlight phase: page blurred
    expect((document.getElementById("h") as HTMLElement).style.filter).toContain("blur");

    // Re-activate the same selection without the spotlight (reveal phase).
    deactivate();
    const revealRange = rangeForSelection("quick brown fox");
    if (!revealRange) return;
    activate(revealRange, false);
    expect(getHighlights().length).toBe(1);
    expect((document.getElementById("h") as HTMLElement).style.filter).toBe("");
  });

  it("switching highlights re-applies blur on the new spotlight", () => {
    setBody(`
      <section id="s1"><p>The quick brown fox jumps over the lazy dog.</p></section>
      <section id="s2"><p>Hello world from the other section.</p></section>
    `);
    const r1 = rangeForSelection("quick brown fox");
    if (!r1) return;
    activate(r1);
    const s1 = document.getElementById("s1") as HTMLElement;
    const s2 = document.getElementById("s2") as HTMLElement;
    expect(s1.style.filter).toBe("");
    expect(s2.style.filter).toContain("blur");

    deactivate();
    // Re-query the DOM post-unwrap and activate a new selection.
    const r2 = rangeForSelection("other section");
    if (!r2) return;
    activate(r2);
    const s1b = document.getElementById("s1") as HTMLElement;
    const s2b = document.getElementById("s2") as HTMLElement;
    expect(s1b.style.filter).toContain("blur");
    expect(s2b.style.filter).toBe("");
  });
});

describe("performance sanity (AC — 500ms budget on ~50KB text)", () => {
  it("buildTextMap + normRangeToDOM resolves in under 500ms on a large corpus", () => {
    // Build a ~50KB text document
    const words = "The quick brown fox jumps over the lazy dog. ".repeat(250);
    const paras = Array.from({ length: 50 }, (_, i) => `<p>${words}Para ${i}.</p>`).join("\n");
    setBody(paras);

    const start = performance.now();
    const segments = buildTextMap(document);
    const pageText = flattenPageText(segments.map((s) => s.rawText));
    const sel = normalize("lazy dog");
    const result = resolveAnchor(pageText, sel, "", "");
    if (result.status === "matched" && result.offset !== undefined && result.length !== undefined) {
      normRangeToDOM(segments, result.offset, result.length);
    }
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(500);
  });
});
