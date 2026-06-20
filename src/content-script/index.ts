import { clearSelection } from "../selection-capture/index.js";
import { captureSelectionWithContext } from "../selection-capture/orchestrate.js";
import { detectAndDecode } from "../replay/detector.js";
import {
  buildReplayState,
  navigateNext,
  navigatePrev,
  isSpotlightActive,
} from "../replay/state.js";
import {
  buildTextMap,
  normRangeToDOM,
  pageTextFromSegments,
  type TextSegment,
} from "../replay/text-map.js";
import { resolveAnchor } from "../resolver/index.js";
import { SPOTLIGHT_ENABLED } from "../shared/config.js";
import { activate, deactivate, scrollHighlightIntoView } from "../highlight-renderer/index.js";
import type { ExtensionMessage, ReplayItem, SelectionItem } from "../shared/types.js";
import type { ReplayState } from "../replay/state.js";

/**
 * Build-time flag, replaced by tsup `define`. True only in the e2e build
 * (ANCHAR_E2E=1); production bundles inline `false`, so the dead `if` branch below
 * is eliminated and the page-facing `anchar:capture` bridge ships nowhere.
 */
declare const __ANCHAR_E2E_HOOKS__: boolean;

/** Matched replay items cached by normalized offset/length, not live DOM Range objects. */
let _matchedReplayItems: ReplayItem[] = [];
let _replayState: ReplayState | null = null;

/**
 * The decoded selection items for the current page, kept so the render path can
 * RE-RESOLVE each highlight against the live DOM at navigation time (see
 * renderReplayState). Detection-time offsets cannot be trusted on dynamic pages
 * whose text content shifts after load (hydration, reveal animations, lazy
 * content); re-resolving keeps the offset and the text map in one coordinate
 * space by construction.
 */
let _decodedItems: SelectionItem[] = [];

/** Last non-empty page selection snapshot, used when Chromium side panels steal focus. */
let _cachedSelection: { range: Range; rawText: string } | null = null;

/**
 * Cached replay snapshot so a side panel that opens *after* DOMContentLoaded can
 * pull the state via GET_REPLAY_STATE instead of missing the one-shot broadcast.
 * Codex adversarial review F2: fire-and-forget replay state was losing sequences
 * when users opened the panel after navigation.
 */
let _cachedReplaySnapshot: ExtensionMessage | null = null;

/**
 * Read current selection, build item with live-DOM context, clear, forward to
 * background for persistence. Background persists by tab id (Codex F9+F10) and
 * broadcasts CAPTURE_LIST_UPDATED to any listening panel; when no panel is
 * open the capture is still retained.
 */
export function captureAndSend(): void {
  const snapshot = getSelectionSnapshot();
  if (!snapshot) {
    sendToBackground({ type: "STORE_SELECTION", payload: { status: "empty" } });
    return;
  }

  const { range, rawText } = snapshot;
  const item = captureSelectionWithContext(range, rawText);

  if (item === null) {
    sendToBackground({
      type: "STORE_SELECTION",
      payload: { status: "rejected", reason: "whitespace-only" },
    });
    return;
  }

  clearSelection();
  _cachedSelection = null;
  // CAPTURE_APPEND is the authoritative persistence path (background stores it);
  // also fire the legacy STORE_SELECTION success message for panels that listen
  // directly for the user-facing status text.
  sendToBackground({ type: "CAPTURE_APPEND", payload: { item } });
  sendToBackground({ type: "STORE_SELECTION", payload: { status: "ok", item } });
}

/**
 * Render the highlight for the given replay state onto the page.
 *
 * Neutral slides (intro = -1, outro = matchedItems.length) return the page to
 * its untouched state (no highlight, no blur). On an active slide the matched
 * fragment is highlighted; the spotlight blur is applied only in the "spotlight"
 * phase and dropped in the "reveal" phase — and only when SPOTLIGHT_ENABLED is
 * set. With the spotlight off, the page is never blurred (plain highlight).
 */
function renderReplayState(state: ReplayState): void {
  const item = _matchedReplayItems[state.currentIndex];
  if (!item) {
    // Leaving an active slide for a neutral one — fade the blur out smoothly.
    deactivate(true);
    return;
  }

  // Rebuild the DOM range from the current page text map every time. Reusing
  // a live Range across prior highlight wrap/unwrap cycles can leave it bound
  // to split/normalized-away text nodes and produce empty marks on navigation.
  // Fade any existing blur out; if the new slide is a spotlight, activate()
  // fades the new blur back in.
  deactivate(true);
  const segments = buildTextMap(document);
  const range = resolveItemToRange(item, segments);
  if (!range) return;
  activate(range, isSpotlightActive(state, SPOTLIGHT_ENABLED));
  scrollHighlightIntoView();
}

/**
 * Resolve a matched replay item to a DOM Range against the *current* text map.
 *
 * The offset/length stored on the item were computed at detection time. On a
 * page whose text shifts after load (React hydration, scroll-reveal animations,
 * lazily-rendered sections), those offsets refer to a stale coordinate space and
 * would place the highlight off its passage. So we re-resolve the original
 * selected text + context against page text derived from the SAME segments we
 * map through — guaranteeing the offset and the segments agree. We fall back to
 * the stored offset only when the source text is somehow unavailable, and skip
 * rendering (return null) when re-resolution no longer matches, rather than draw
 * a highlight at a wrong location.
 */
export function resolveItemToRange(
  item: ReplayItem,
  segments: TextSegment[],
  decoded: SelectionItem[] = _decodedItems,
): Range | null {
  const src = decoded.find((d) => d.id === item.sourceSelectionId);
  if (!src) return normRangeToDOM(segments, item.offset, item.length);

  const pageText = pageTextFromSegments(segments);
  const res = resolveAnchor(
    pageText,
    src.selectedTextNormalized,
    src.prefixContextNormalized,
    src.suffixContextNormalized,
  );
  if (res.status !== "matched" || res.offset === undefined || res.length === undefined) {
    return null;
  }
  return normRangeToDOM(segments, res.offset, res.length);
}

function publishReplayState(): void {
  if (_replayState === null) return;
  sendToBackground({
    type: "REPLAY_STATE_UPDATE",
    payload: { replayState: _replayState },
  });
}

function setReplayIndex(index: number): void {
  if (_replayState === null) return;
  // Accept the full presentation range: -1 (intro) through matchedItems.length (outro).
  if (index < -1 || index > _matchedReplayItems.length) return;
  // A bare index jump lands on the slide's "spotlight" phase (highlight + blur).
  _replayState = { ..._replayState, currentIndex: index, phase: "spotlight" };
  renderReplayState(_replayState);
  publishReplayState();
}

function navigateReplay(direction: "next" | "prev"): void {
  if (_replayState === null) return;
  const nextState =
    direction === "next"
      ? navigateNext(_replayState, SPOTLIGHT_ENABLED)
      : navigatePrev(_replayState, SPOTLIGHT_ENABLED);
  _replayState = nextState;
  renderReplayState(nextState);
  publishReplayState();
}

/**
 * Run the full replay detection + resolution flow after the page is ready.
 *
 * `hashOverride` is a test seam: integration tests pass a hash directly because
 * assigning `globalThis.location` inside happy-dom has subtle binding pitfalls.
 * Production callers omit it and we fall back to `location.hash`.
 */
export function runReplayDetection(hashOverride?: string): void {
  const hash = hashOverride ?? (typeof location !== "undefined" ? location.hash : "");
  const result = detectAndDecode(hash);

  if (result.kind === "none") {
    _matchedReplayItems = [];
    _decodedItems = [];
    _replayState = null;
    _cachedReplaySnapshot = null;
    // Tell background to clear any stale snapshot stored for this tab
    sendToBackground({ type: "REPLAY_CLEARED" });
    return;
  }

  if (result.kind === "decode_error") {
    _matchedReplayItems = [];
    _decodedItems = [];
    _replayState = null;
    const snapshot: ExtensionMessage = { type: "REPLAY_DECODE_FAILED" };
    _cachedReplaySnapshot = snapshot;
    sendToBackground(snapshot);
    return;
  }

  // Retain the decoded items so the render path can re-resolve against the live
  // DOM at navigation time (see resolveItemToRange).
  _decodedItems = result.items;

  // Notify panel that we have decoded items
  sendToBackground({ type: "REPLAY_DATA_READY", payload: { items: result.items } });

  // Build text map and resolve each item to a DOM Range
  const segments = buildTextMap(document);
  const pageText = pageTextFromSegments(segments);

  const replayState = buildReplayState(result.items, pageText);
  _matchedReplayItems = [...replayState.matchedItems];
  _replayState = replayState;

  const sequenceReady: ExtensionMessage = {
    type: "REPLAY_SEQUENCE_READY",
    payload: {
      matched: replayState.matchedItems.length,
      total: replayState.totalDecoded,
      replayState,
    },
  };
  _cachedReplaySnapshot = sequenceReady;
  sendToBackground(sequenceReady);

  // Presentation model: start at the intro (currentIndex = -1). The page
  // stays untouched until the user advances into the first highlight with
  // Next / Alt+ArrowDown.
}

/**
 * Send to the background worker (and indirectly, to any listening panel).
 * Background persists tab-scoped state; panel renders. If neither listener
 * exists we still swallow the rejection — the caller is fire-and-forget.
 */
function sendToBackground(msg: ExtensionMessage): void {
  if (typeof chrome !== "undefined" && chrome.runtime) {
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch {
      // No extension context — e.g. unit tests. Ignore.
    }
  }
}

function getSelectionSnapshot(): { range: Range; rawText: string } | null {
  const live = readLiveSelectionSnapshot();
  if (live) {
    _cachedSelection = live;
    return live;
  }

  // Chromium side panels can remove the live DOM selection before the content
  // script receives the capture message. Reuse the last in-page selection only
  // when the document no longer has focus.
  if (typeof document !== "undefined" && !document.hasFocus() && isCachedSelectionUsable()) {
    return {
      range: _cachedSelection!.range.cloneRange(),
      rawText: _cachedSelection!.rawText,
    };
  }
  return null;
}

function readLiveSelectionSnapshot(): { range: Range; rawText: string } | null {
  const sel = typeof window !== "undefined" ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return null;
  const rawText = sel.toString();
  if (rawText.length === 0) return null;
  return { range: sel.getRangeAt(0).cloneRange(), rawText };
}

function isCachedSelectionUsable(): boolean {
  if (!_cachedSelection) return false;
  return (
    _cachedSelection.range.startContainer.isConnected &&
    _cachedSelection.range.endContainer.isConnected &&
    _cachedSelection.rawText.length > 0
  );
}

function updateCachedSelection(): void {
  const live = readLiveSelectionSnapshot();
  if (live) {
    _cachedSelection = live;
    return;
  }

  // Do not clear on focus loss; Chromium/Brave may temporarily zero out the
  // live selection when the side panel is clicked.
  if (typeof document !== "undefined" && document.hasFocus()) {
    _cachedSelection = null;
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function shouldHandlePresentationShortcut(evt: KeyboardEvent): "next" | "prev" | null {
  if (_replayState === null || _matchedReplayItems.length === 0) return null;
  if (evt.defaultPrevented || isEditableTarget(evt.target)) return null;
  if (evt.shiftKey || evt.ctrlKey) return null;

  const usesPresentationModifier = evt.metaKey || evt.altKey;
  if (!usesPresentationModifier) return null;
  if (evt.key === "ArrowDown") return "next";
  if (evt.key === "ArrowUp") return "prev";
  return null;
}

function handlePresentationShortcut(evt: KeyboardEvent): void {
  const direction = shouldHandlePresentationShortcut(evt);
  if (direction === null) return;
  evt.preventDefault();
  evt.stopPropagation();
  navigateReplay(direction);
}

/**
 * Return the cached replay snapshot. Exported for tests and for panels that
 * want synchronous access (e.g. when the script and panel share a module
 * context during unit testing).
 */
export function getCachedReplaySnapshot(): ExtensionMessage | null {
  return _cachedReplaySnapshot;
}

// Handle messages from side panel
if (typeof chrome !== "undefined" && chrome.runtime) {
  chrome.runtime.onMessage.addListener((msg: ExtensionMessage) => {
    if (msg.type === "STORE_SELECTION") {
      captureAndSend();
    } else if (msg.type === "ACTIVATE_REPLAY_ITEM") {
      const payload = msg.payload as { index: number };
      setReplayIndex(payload.index);
    } else if (msg.type === "NAVIGATE_REPLAY_NEXT") {
      navigateReplay("next");
    } else if (msg.type === "NAVIGATE_REPLAY_PREV") {
      navigateReplay("prev");
    } else if (msg.type === "REPLAY_NAVIGATE") {
      // Legacy: content script receives updated state and activates current index
      const payload = msg.payload as { index: number };
      setReplayIndex(payload.index);
    } else if (msg.type === "GET_REPLAY_STATE") {
      // Panel opened after page load — replay the cached snapshot if we have one.
      if (_cachedReplaySnapshot) {
        sendToBackground(_cachedReplaySnapshot);
      }
    }
  });
}

// Run replay detection on DOMContentLoaded
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      runReplayDetection();
    });
  } else {
    runReplayDetection();
  }

  document.addEventListener("selectionchange", updateCachedSelection);
  document.addEventListener("mouseup", updateCachedSelection);
  document.addEventListener("keyup", updateCachedSelection);
  document.addEventListener("keydown", handlePresentationShortcut, true);

  // E2E test hook: allow Playwright to trigger capture via a CustomEvent
  // (content scripts run in an isolated world; CustomEvent on document bridges the gap).
  // `__ANCHAR_E2E_HOOKS__` is a build-time literal (false in production, true in the
  // e2e build), so esbuild eliminates this whole branch from production bundles.
  if (__ANCHAR_E2E_HOOKS__) {
    document.addEventListener("anchar:capture", () => {
      captureAndSend();
    });
  }
}
