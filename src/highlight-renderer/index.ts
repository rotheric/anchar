/**
 * Highlight renderer: wraps a Range in one or more <mark class="anchar-highlight-active"> nodes.
 *
 * Simple inline ranges use Range.surroundContents for a single mark. Anything else
 * (ranges that cross element boundaries, including block boundaries like <p> to
 * <blockquote>) is wrapped text-node-by-text-node: each text node fragment inside
 * the range becomes its own <mark>, so we never reparent non-text content and
 * never produce invalid DOM. The deactivate step unwraps every mark we created.
 *
 * CSS injected via a plain <style> tag rather than adopted stylesheets — Firefox < 101
 * had flaky CSSStyleSheet constructor support, so plain injection is safer for the prototype.
 */

import { HIGHLIGHT_CLASS, HIGHLIGHT_BG_COLOR } from "../shared/config.js";

const STYLE_ID = "anchar-highlight-style";
const SPOTLIGHT_BLUR = "blur(2.5px)";

/** Duration of the spotlight blur fade-in / fade-out, in milliseconds. */
const BLUR_TRANSITION_MS = 280;

/**
 * Class carrying the `transition: filter` rule. Added to every element/wrapper
 * we blur so the `filter` change animates, removed again once the blur is fully
 * cleared. Kept as a class (not an inline `transition`) so we never clobber a
 * page's own inline transition and cleanup is a single class removal.
 */
const BLUR_ANIM_CLASS = "anchar-blur-anim";

/** Candidate text colors for the highlight; we pick whichever contrasts more. */
const DARK_TEXT = "#1a1a1a";
const LIGHT_TEXT = "#ffffff";

/**
 * Pick a highlight text color that stays readable on top of `bgColor`.
 *
 * The page's own text color can be anything (white on a dark theme, for
 * instance), so inheriting it risks unreadable combinations like white text on
 * our yellow highlight. Instead we derive the text color from the highlight
 * *background* using the WCAG relative-luminance contrast formula and return
 * whichever of near-black / white contrasts more strongly. For the default
 * yellow this yields dark text; for a dark custom background it yields white.
 *
 * Unparseable input falls back to dark text (readable on the default yellow).
 */
export function readableTextColor(bgColor: string): string {
  const rgb = parseColorToRgb(bgColor);
  if (!rgb) return DARK_TEXT;
  const bgLum = relativeLuminance(rgb);
  const contrastWithDark = contrastRatio(bgLum, relativeLuminance({ r: 26, g: 26, b: 26 }));
  const contrastWithLight = contrastRatio(bgLum, relativeLuminance({ r: 255, g: 255, b: 255 }));
  return contrastWithDark >= contrastWithLight ? DARK_TEXT : LIGHT_TEXT;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Parse `#rgb` / `#rrggbb` (case-insensitive) into 0–255 channels. */
function parseColorToRgb(color: string): Rgb | null {
  const hex = color.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return {
      r: parseInt(hex[0] + hex[0], 16),
      g: parseInt(hex[1] + hex[1], 16),
      b: parseInt(hex[2] + hex[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }
  return null;
}

/** WCAG 2.x relative luminance of an sRGB color. */
function relativeLuminance({ r, g, b }: Rgb): number {
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two relative luminances (1 … 21). */
function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Inject the highlight CSS once into the page. */
function ensureStyle(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  // Use a contrast-detected text color so the highlighted passage is always
  // readable, and `!important` on both color properties so page stylesheets
  // (e.g. a dark theme styling `mark`) can't override the highlight into an
  // unreadable combination.
  const textColor = readableTextColor(HIGHLIGHT_BG_COLOR);
  style.textContent =
    `mark.${HIGHLIGHT_CLASS} { ` +
    `background-color: ${HIGHLIGHT_BG_COLOR} !important; ` +
    `color: ${textColor} !important; ` +
    `border-radius: 2px; }\n` +
    // Smooth fade for the spotlight blur. `!important` so a page-wide
    // `transition: none` rule cannot defeat it.
    `.${BLUR_ANIM_CLASS} { transition: filter ${BLUR_TRANSITION_MS}ms ease-in-out !important; }`;
  document.head?.appendChild(style);
}

/** All <mark> elements we injected for the current active highlight. */
let _activeMarks: HTMLElement[] = [];

/**
 * Bookkeeping for the spotlight blur. Two kinds of entries:
 *   - "style": we applied inline `filter: blur(...)` to an existing element;
 *     restore means write back the original inline filter (or remove the
 *     property entirely if none was set inline, so stylesheet rules resume).
 *   - "wrap": we wrapped a loose text node in a `<span>` so it could receive
 *     a filter; restore means unwrap the span.
 */
type BlurEntry =
  | {
      kind: "style";
      el: HTMLElement;
      hadInlineFilter: boolean;
      prevInlineFilter: string;
      /** Filter value *without* our blur — what we animate back to on fade-out. */
      baseFilter: string;
    }
  | { kind: "wrap"; wrapper: HTMLElement };
let _blurredNodes: BlurEntry[] = [];

/**
 * Deferred fade-out cleanup. While the spotlight blur is animating out, the
 * elements/wrappers stay in the DOM so the transition can play; the structural
 * restore (unwrap spans, put inline filters back) runs once the animation ends.
 * `null` when no fade-out is in flight.
 */
let _pendingBlurFinalize: (() => void) | null = null;
let _blurFadeTimer: ReturnType<typeof setTimeout> | null = null;

const BLUR_WRAPPER_CLASS = "anchar-blur-wrapper";

/** Honor the user's reduced-motion preference by skipping the blur animation. */
function prefersReducedMotion(): boolean {
  const win = typeof document !== "undefined" ? document.defaultView : null;
  try {
    return !!win?.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Activate a highlight for the given Range. Deactivates any previous highlight first.
 * Silent on failure (AC-023: never mutate the page in a way that leaves visible damage).
 *
 * `spotlight` (default `true`) controls the de-emphasis blur: when `true` the
 * rest of the page is blurred to focus attention on the highlight; when `false`
 * the highlight is shown on its own with the page left un-blurred (the "reveal"
 * presentation phase).
 */
export function activate(range: Range, spotlight = true): void {
  if (typeof document === "undefined") return;
  deactivate();
  ensureStyle();

  const doc = range.startContainer.ownerDocument ?? document;

  // Fast path: simple inline range
  try {
    const simpleMark = doc.createElement("mark");
    simpleMark.className = HIGHLIGHT_CLASS;
    const clone = range.cloneRange();
    clone.surroundContents(simpleMark);
    _activeMarks = [simpleMark];
    if (spotlight) applySpotlightBlur(_activeMarks);
    return;
  } catch {
    // Range crosses element boundary — fall through to per-text-node wrapping
  }

  const marks = wrapEachTextNode(doc, range);
  if (marks.length > 0) {
    _activeMarks = marks;
  }
  if (spotlight) applySpotlightBlur(_activeMarks);
}

/**
 * Remove every <mark> we injected for the current highlight, restoring original text nodes.
 *
 * `animateBlurOut` (default `false`) fades the spotlight blur out smoothly
 * instead of clearing it instantly. The mark itself is always removed
 * immediately — only the blur animates. Callers that tear down hard (page
 * unload, replay cleared, defensive sweeps) keep the default instant behavior.
 */
export function deactivate(animateBlurOut = false): void {
  clearSpotlightBlur(animateBlurOut);
  for (const mark of _activeMarks) unwrapMark(mark);
  _activeMarks = [];
}

/**
 * Defensive cleanup: deactivate current marks AND sweep any `mark.anchar-highlight-active`
 * left behind from a prior session/page.
 */
export function deactivateAllHighlights(): void {
  if (typeof document === "undefined") return;
  // Hard sweep: snap any in-flight blur fade-out to a clean state immediately.
  flushPendingBlurFinalize();
  deactivate();
  document.querySelectorAll(`mark.${HIGHLIGHT_CLASS}`).forEach((el) => {
    unwrapMark(el as HTMLElement);
  });
}

/** Scroll the first active mark into view (smooth, centered). */
export function scrollHighlightIntoView(): void {
  if (typeof document === "undefined") return;
  const el = _activeMarks[0] ?? document.querySelector(`mark.${HIGHLIGHT_CLASS}`);
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ── Internals ────────────────────────────────────────────────────────────────

/**
 * Wrap every text-node portion inside the range in its own <mark>, splitting
 * text nodes where the range starts and ends. Returns the list of marks.
 *
 * This never reparents element subtrees, so it produces valid DOM for any range
 * — including ranges that cross block boundaries (e.g. from <p>a|bc</p> to
 * <blockquote>de|f</blockquote>).
 */
function wrapEachTextNode(doc: Document, range: Range): HTMLElement[] {
  const marks: HTMLElement[] = [];
  const textNodes = collectTextNodesIn(range);
  if (textNodes.length === 0) return marks;

  for (const textNode of textNodes) {
    let chunk: Text | null = textNode;

    // Trim to the portion covered by the range
    if (chunk === range.startContainer && range.startOffset > 0) {
      chunk = chunk.splitText(range.startOffset);
    }
    if (chunk === range.endContainer) {
      // After any prior split, range.endOffset still refers to the original
      // container's coordinates; adjust when we split off a head portion.
      const headSplit =
        textNode === range.startContainer && chunk !== textNode ? range.startOffset : 0;
      const tailOffset = range.endOffset - headSplit;
      if (tailOffset < chunk.length) chunk.splitText(tailOffset);
    } else if (textNode !== range.endContainer && textNode === range.startContainer) {
      // Start container, no end container here — already trimmed head above.
    }

    if (!chunk || chunk.length === 0) continue;

    try {
      const mark = doc.createElement("mark");
      mark.className = HIGHLIGHT_CLASS;
      chunk.parentNode?.insertBefore(mark, chunk);
      mark.appendChild(chunk);
      marks.push(mark);
    } catch {
      // Cannot wrap this fragment (e.g. detached parent) — skip and continue
    }
  }

  return marks;
}

function collectTextNodesIn(range: Range): Text[] {
  const doc = range.commonAncestorContainer.ownerDocument ?? document;
  const root = range.commonAncestorContainer;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ALL, {
    acceptNode: () => NodeFilter.FILTER_ACCEPT,
  });

  const out: Text[] = [];
  let n: Node | null = walker.currentNode;
  // Include root itself if it's a text node
  if (root.nodeType === 3 && rangeContainsNode(range, root)) {
    out.push(root as Text);
  }
  while ((n = walker.nextNode())) {
    if (n.nodeType !== 3) continue;
    if (!rangeContainsNode(range, n)) continue;
    out.push(n as Text);
  }
  return out;
}

function rangeContainsNode(range: Range, node: Node): boolean {
  if (node === range.startContainer || node === range.endContainer) return true;
  try {
    // Range.intersectsNode is standard but not on happy-dom in every version
    const doc = node.ownerDocument ?? document;
    const probe = doc.createRange();
    probe.selectNodeContents(node);
    // Node overlaps the range if probe.end > range.start && probe.start < range.end
    const cmpEndStart = range.compareBoundaryPoints(Range.START_TO_END, probe);
    const cmpStartEnd = range.compareBoundaryPoints(Range.END_TO_START, probe);
    return cmpEndStart >= 0 && cmpStartEnd <= 0;
  } catch {
    return false;
  }
}

function unwrapMark(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
  parent.removeChild(mark);
  parent.normalize?.();
}

/**
 * Spotlight effect: blur everything on the page *except* the ancestor chain of
 * each active mark.
 *
 * We walk up from each mark to <body>, collecting ancestors into a "protected"
 * set. At every protected anchor (except the marks themselves) we visit its
 * direct child nodes and handle them by kind:
 *   - Element child not in the protected set → apply inline `filter: blur(...)`.
 *     To avoid clobbering a stylesheet-defined filter for the duration of the
 *     highlight, we read the child's computed filter first (which reflects
 *     both inline and stylesheet values) and compose it with our blur.
 *   - Visible text node child → wrap it in a `<span>` that carries the blur
 *     filter, because CSS filters can't apply to a bare text node. This
 *     catches cases like `<p>before <span>hit</span> after</p>` where the
 *     loose "before " / " after" text would otherwise stay sharp.
 *
 * The marks themselves are protected but we skip iterating into them, so the
 * highlighted text is never blurred.
 */
function applySpotlightBlur(marks: HTMLElement[]): void {
  if (typeof document === "undefined") return;
  if (marks.length === 0) return;
  const body = document.body;
  if (!body) return;

  // A new spotlight supersedes any blur still fading out — snap that cleanup to
  // done first so we start from a clean base (and never clobber the new blur).
  flushPendingBlurFinalize();

  const animate = !prefersReducedMotion();

  const markSet = new Set<Element>(marks);
  const protectedSet = new Set<Element>(markSet);
  for (const mark of marks) {
    let cur: Element | null = mark.parentElement;
    while (cur) {
      protectedSet.add(cur);
      if (cur === body) break;
      cur = cur.parentElement;
    }
  }

  const win = document.defaultView;

  // Pass 1: create wrappers and record entries with their pre-blur base value.
  // Animated targets get the transition class and start at their base value
  // (wrappers at `none`) so the subsequent change to blur animates.
  for (const anchor of protectedSet) {
    if (markSet.has(anchor)) continue;
    for (const child of Array.from(anchor.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element;
        if (protectedSet.has(el)) continue;
        if (!(el instanceof HTMLElement)) continue;
        prepareBlurElement(el, win, animate);
      } else if (child.nodeType === Node.TEXT_NODE) {
        const text = child as Text;
        if (!text.data || !text.data.trim()) continue;
        const wrapper = wrapTextInBlurSpan(text, animate);
        if (wrapper) _blurredNodes.push({ kind: "wrap", wrapper });
      }
    }
  }

  // Commit the base values so the browser has a "from" state to animate out of,
  // then apply the blur in a second pass so it transitions in.
  if (animate) void body.offsetHeight; // force reflow

  for (const entry of _blurredNodes) {
    if (entry.kind === "style") {
      entry.el.style.filter = entry.baseFilter
        ? `${entry.baseFilter} ${SPOTLIGHT_BLUR}`
        : SPOTLIGHT_BLUR;
    } else {
      entry.wrapper.style.filter = SPOTLIGHT_BLUR;
    }
  }
}

/**
 * Record `el` as a blur target and prepare it for the fade-in. Reads the
 * element's effective filter (inline or stylesheet-defined, via
 * `getComputedStyle`) so a pre-existing visual filter is preserved and composed
 * with our blur rather than erased. The blur itself is applied later, in
 * `applySpotlightBlur`'s second pass.
 */
function prepareBlurElement(el: HTMLElement, win: Window | null, animate: boolean): void {
  const hadInlineFilter = el.style.filter !== "";
  const prevInlineFilter = el.style.filter;

  let base = prevInlineFilter;
  if (!base && win) {
    try {
      const computed = win.getComputedStyle(el).filter;
      if (computed && computed !== "none") base = computed;
    } catch {
      // getComputedStyle can throw on detached nodes — fall through to plain blur
    }
  }

  if (animate) el.classList.add(BLUR_ANIM_CLASS);
  _blurredNodes.push({ kind: "style", el, hadInlineFilter, prevInlineFilter, baseFilter: base });
}

function wrapTextInBlurSpan(text: Text, animate: boolean): HTMLElement | null {
  const parent = text.parentNode;
  if (!parent) return null;
  const doc = text.ownerDocument ?? document;
  try {
    const span = doc.createElement("span");
    span.className = animate ? `${BLUR_WRAPPER_CLASS} ${BLUR_ANIM_CLASS}` : BLUR_WRAPPER_CLASS;
    // Start un-blurred; the blur is set in the second pass so it fades in.
    parent.insertBefore(span, text);
    span.appendChild(text);
    return span;
  } catch {
    return null;
  }
}

/**
 * Clear the spotlight blur. When `animateOut` is set (and motion is allowed),
 * the blur fades back to each target's base value and the structural restore is
 * deferred until the animation ends; otherwise it is restored immediately.
 */
function clearSpotlightBlur(animateOut: boolean): void {
  // NB: we deliberately do not flush a *pending* fade-out here. When the content
  // script does deactivate(true) → activate(range, /*reveal*/ false), the inner
  // deactivate() reaches this with no active blur; flushing would snap the
  // fade-out we just started. A pending fade-out is only ever superseded by a
  // new spotlight (applySpotlightBlur) or a hard teardown (deactivateAllHighlights).
  if (_blurredNodes.length === 0) return;

  const entries = _blurredNodes;
  _blurredNodes = [];

  if (!animateOut || prefersReducedMotion()) {
    finalizeBlurEntries(entries);
    return;
  }

  // Animate each target back to its base value (wrappers to `none`), then run
  // the structural restore once the transition has had time to play.
  for (const entry of entries) {
    if (entry.kind === "style") {
      entry.el.style.filter = entry.baseFilter || "none";
    } else {
      entry.wrapper.style.filter = "none";
    }
  }

  const finalize = (): void => finalizeBlurEntries(entries);
  _pendingBlurFinalize = finalize;
  const schedule =
    typeof document !== "undefined" && document.defaultView?.setTimeout
      ? document.defaultView.setTimeout.bind(document.defaultView)
      : setTimeout;
  _blurFadeTimer = schedule(() => {
    _blurFadeTimer = null;
    _pendingBlurFinalize = null;
    finalize();
  }, BLUR_TRANSITION_MS);
}

/** Structural restore: remove the transition class, put filters back, unwrap spans. */
function finalizeBlurEntries(entries: BlurEntry[]): void {
  // Process in reverse so later DOM mutations (wrap spans) are undone before
  // earlier style restores touch their parents.
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === "style") {
      entry.el.classList.remove(BLUR_ANIM_CLASS);
      if (entry.hadInlineFilter) {
        entry.el.style.filter = entry.prevInlineFilter;
      } else {
        entry.el.style.removeProperty("filter");
        if (entry.el.getAttribute("style") === "") {
          entry.el.removeAttribute("style");
        }
      }
      if (entry.el.getAttribute("class") === "") entry.el.removeAttribute("class");
    } else {
      unwrapBlurSpan(entry.wrapper);
    }
  }
}

/** Run any deferred fade-out cleanup immediately (cancelling its timer). */
function flushPendingBlurFinalize(): void {
  if (_blurFadeTimer !== null) {
    const cancel =
      typeof document !== "undefined" && document.defaultView?.clearTimeout
        ? document.defaultView.clearTimeout.bind(document.defaultView)
        : clearTimeout;
    cancel(_blurFadeTimer);
    _blurFadeTimer = null;
  }
  const pending = _pendingBlurFinalize;
  _pendingBlurFinalize = null;
  pending?.();
}

function unwrapBlurSpan(wrapper: HTMLElement): void {
  const parent = wrapper.parentNode;
  if (!parent) return;
  while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
  parent.removeChild(wrapper);
  parent.normalize?.();
}
