import { initialState, reduce } from "../panel-state/index.js";
import type { PanelState } from "../panel-state/index.js";
import type { ExtensionMessage, SelectionItem } from "../shared/types.js";
import type { ReplayState, ReplayStatus } from "../replay/state.js";
import { navigateNext, navigatePrev, isPrevDisabled, isNextDisabled } from "../replay/state.js";

export type { PanelState };

export interface FullPanelState {
  capture: PanelState;
  replay: ReplayState | null;
  replayStatus: string;
  copyStatus: string;
}

let _captureState = initialState();
let _replayState: ReplayState | null = null;
let _replayStatus = "";
let _copyStatus = "";
let _onStateChange: ((s: FullPanelState) => void) | null = null;

/**
 * Active tab this panel is bound to. Set at hydration time. All inbound
 * tab-scoped messages (CAPTURE_LIST_UPDATED, REPLAY_*) are dropped when their
 * payload.tabId does not match — this prevents tab A's content from polluting
 * tab B's panel view (Codex F10).
 */
let _activeTabId: number | null = null;

export function setActiveTabId(tabId: number | null): void {
  _activeTabId = tabId;
}

export function getActiveTabId(): number | null {
  return _activeTabId;
}

function fullState(): FullPanelState {
  return {
    capture: _captureState,
    replay: _replayState,
    replayStatus: _replayStatus,
    copyStatus: _copyStatus,
  };
}

/** Register a callback invoked whenever panel state changes. */
export function onStateChange(cb: (s: FullPanelState) => void): void {
  _onStateChange = cb;
}

export function getState(): FullPanelState {
  return fullState();
}

function notifyChange(): void {
  _onStateChange?.(fullState());
}

function dispatch(action: Parameters<typeof reduce>[1]): void {
  _captureState = reduce(_captureState, action);
  notifyChange();
}

/**
 * Inbound-message predicate: once this panel is bound to a tab, every message
 * MUST carry a matching `tabId` in its payload. Untagged messages are rejected
 * because chrome.runtime.sendMessage fans out to every extension page, so
 * content-script broadcasts from tab A would otherwise land in tab B's panel
 * (Codex F12). The background worker re-broadcasts tab-scoped updates with
 * the correct tabId in the payload; panels trust only those.
 *
 * When activeTabId is null the panel is in unbound mode (tests, early init,
 * or the `?tabUrl=`-only test harness) and accepts everything.
 */
function isForActiveTab(payload: unknown): boolean {
  if (_activeTabId === null) return true;
  if (typeof payload !== "object" || payload === null) return false;
  const p = payload as { tabId?: number };
  if (typeof p.tabId !== "number") return false;
  return p.tabId === _activeTabId;
}

/** Handle incoming runtime message from content script or background. */
export function handleMessage(msg: ExtensionMessage): void {
  if (msg.type === "STORE_SELECTION") {
    if (!isForActiveTab(msg.payload)) return;
    const payload = msg.payload as { status: string; item?: SelectionItem; reason?: string };
    // Status text only — the authoritative append happens via CAPTURE_LIST_UPDATED
    // from the background worker (which persists). We still render the transient
    // status message for UX feedback.
    if (payload.status === "ok") {
      dispatch({ type: "SET_STATUS", message: "Selection stored" });
    } else if (payload.status === "rejected") {
      dispatch({ type: "SET_STATUS", message: "Selection rejected: empty or whitespace only" });
    } else if (payload.status === "empty") {
      dispatch({ type: "SET_STATUS", message: "No text selected" });
    }
  } else if (msg.type === "CAPTURE_LIST_UPDATED") {
    if (!isForActiveTab(msg.payload)) return;
    const payload = msg.payload as { tabId: number; items: SelectionItem[] };
    dispatch({ type: "REPLACE_ALL", items: payload.items });
  } else if (msg.type === "REPLAY_STATE_UPDATE") {
    if (!isForActiveTab(msg.payload)) return;
    const payload = msg.payload as { replayState: ReplayState; statusText?: string };
    _replayState = payload.replayState;
    _replayStatus = payload.statusText ?? replayStatusText(_replayState.status, _replayState);
    notifyChange();
  } else if (msg.type === "REPLAY_DECODE_FAILED") {
    if (!isForActiveTab(msg.payload)) return;
    _replayState = null;
    _replayStatus = "Fragment could not be decoded — invalid or corrupt link";
    notifyChange();
  } else if (msg.type === "REPLAY_SEQUENCE_READY") {
    if (!isForActiveTab(msg.payload)) return;
    const payload = msg.payload as {
      tabId?: number;
      matched: number;
      total: number;
      replayState: ReplayState;
    };
    _replayState = payload.replayState;
    _replayStatus = replayStatusText(_replayState.status, _replayState);
    notifyChange();
  } else if (msg.type === "REPLAY_CLEARED") {
    if (!isForActiveTab(msg.payload)) return;
    _replayState = null;
    _replayStatus = "";
    notifyChange();
  }
}

/**
 * Hydrate panel state from a background `STATE_RESPONSE` payload. Called on
 * panel open (see ui.ts) to recover captures and replay snapshot for the
 * current active tab, so a panel opened after the keyboard shortcut fired
 * still sees the stored captures (Codex F9).
 */
export function hydrateFromBackground(state: {
  captures: readonly SelectionItem[];
  replay: ExtensionMessage | null;
}): void {
  dispatch({ type: "REPLACE_ALL", items: state.captures });
  if (state.replay === null) {
    _replayState = null;
    _replayStatus = "";
  } else if (state.replay.type === "REPLAY_SEQUENCE_READY") {
    const p = state.replay.payload as {
      matched: number;
      total: number;
      replayState: ReplayState;
    };
    _replayState = p.replayState;
    _replayStatus = replayStatusText(p.replayState.status, p.replayState);
  } else if (state.replay.type === "REPLAY_DECODE_FAILED") {
    _replayState = null;
    _replayStatus = "Fragment could not be decoded — invalid or corrupt link";
  }
  notifyChange();
}

/** Expose current captures for callers that need to sync to background. */
export function getCaptures(): readonly SelectionItem[] {
  return _captureState.items;
}

/** Remove an item by id. */
export function removeItem(id: string): void {
  dispatch({ type: "REMOVE", id });
}

/** Move item up in the list. */
export function moveUp(id: string): void {
  dispatch({ type: "MOVE_UP", id });
}

/** Move item down in the list. */
export function moveDown(id: string): void {
  dispatch({ type: "MOVE_DOWN", id });
}

/** Set replay to decode-error state. */
export function setReplayDecodeError(): void {
  _replayState = null;
  _replayStatus = "Fragment could not be decoded — invalid or corrupt link";
  notifyChange();
}

/**
 * Navigate to next matched item.
 * Returns the new index to send to content script via ACTIVATE_REPLAY_ITEM.
 */
export function replayNext(): number | null {
  if (!_replayState) return null;
  _replayState = navigateNext(_replayState);
  notifyChange();
  return _replayState.currentIndex;
}

/**
 * Navigate to previous matched item.
 * Returns the new index to send to content script via ACTIVATE_REPLAY_ITEM.
 */
export function replayPrev(): number | null {
  if (!_replayState) return null;
  _replayState = navigatePrev(_replayState);
  notifyChange();
  return _replayState.currentIndex;
}

export function isPrevButtonDisabled(): boolean {
  if (!_replayState) return true;
  if (_replayState.status.type === "zero_match") return true;
  return isPrevDisabled(_replayState);
}

export function isNextButtonDisabled(): boolean {
  if (!_replayState) return true;
  if (_replayState.status.type === "zero_match") return true;
  return isNextDisabled(_replayState);
}

/** True when zero-match — UI should hide Prev/Next entirely. */
export function isZeroMatch(): boolean {
  return _replayState?.status.type === "zero_match";
}

/** Set copy URL status message. */
export function setCopyStatus(msg: string): void {
  _copyStatus = msg;
  notifyChange();
}

/** Reset all state (for testing). */
export function resetState(): void {
  _captureState = initialState();
  _replayState = null;
  _replayStatus = "";
  _copyStatus = "";
  _activeTabId = null;
}

function replayStatusText(status: ReplayStatus, _state: ReplayState): string {
  switch (status.type) {
    case "zero_match":
      return "No selections could be resolved on this page";
    case "active":
      return `${status.matched} of ${status.total} selections matched`;
    case "decode_error":
      return "Could not decode replay data — link may be corrupted";
    default:
      return "";
  }
}
