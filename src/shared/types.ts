/** Status of a captured selection item. */
export type SelectionStatus = "ready" | "ambiguous" | "unmatched" | "invalid";

/** A single captured text selection with normalized anchoring context. */
export interface SelectionItem {
  id: string;
  displayText: string;
  selectedTextNormalized: string;
  prefixContextNormalized: string;
  suffixContextNormalized: string;
  captureOrder: number;
  userOrder: number;
  status: SelectionStatus;
}

/** Resolution status from the replay resolver. */
export type ResolveStatus = "matched" | "unmatched" | "ambiguous";

/** Result of resolving a single anchor against page text. */
export interface ResolveResult {
  status: ResolveStatus;
  offset?: number;
  length?: number;
}

/** A resolved replay item ready for highlight/navigation. */
export interface ReplayItem {
  sourceSelectionId: string;
  order: number;
  resolved: boolean;
  offset: number;
  length: number;
  resolutionStatus: ResolveStatus;
}

/**
 * Message types for runtime messaging between content script, background worker,
 * and side panel. Every cross-context message that affects persisted tab state
 * is tagged with `tabId` in its payload so the background worker can key state
 * correctly and the panel can filter to its active tab (Codex F10).
 */
export type MessageType =
  | "STORE_SELECTION"
  | "STORE_SELECTION_RESPONSE"
  | "GET_REPLAY_STATE"
  | "REPLAY_NAVIGATE"
  | "NAVIGATE_REPLAY_NEXT"
  | "NAVIGATE_REPLAY_PREV"
  | "REPLAY_STATE_UPDATE"
  | "REPLAY_DATA_READY"
  | "REPLAY_DECODE_FAILED"
  | "REPLAY_SEQUENCE_READY"
  | "REPLAY_CLEARED"
  | "ACTIVATE_REPLAY_ITEM"
  | "CAPTURE_APPEND"
  | "CAPTURE_LIST_UPDATED"
  | "GET_STATE"
  | "SET_CAPTURES";

/** Runtime message envelope. */
export interface ExtensionMessage {
  type: MessageType;
  payload?: unknown;
}
