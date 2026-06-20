/**
 * Message router for the background worker.
 *
 * Splits routing by sender context:
 *  - `handleFromContentScript(tabId, msg)` — messages from a content script,
 *    where the browser provides `sender.tab.id`. Persists captures and replay
 *    snapshots, then broadcasts a tabId-tagged update to any listening panel.
 *  - `handleFromPanel(msg)` — messages from the side-panel page, where
 *    `sender.tab` is undefined. Reads or mutates stored state, returns a response
 *    payload when one is expected (GET_STATE).
 *
 * Exported as a pure-ish function (state lives in `./tab-store.js`) so it can
 * be unit-tested without the chrome runtime.
 */

import type { ExtensionMessage, SelectionItem } from "../shared/types.js";
import * as store from "./tab-store.js";

/** The shape of a GET_STATE response payload. */
export interface StateResponse {
  captures: SelectionItem[];
  replay: ExtensionMessage | null;
}

/** Sink for panel-targeted broadcasts (runtime.sendMessage to all extension pages). */
export type Broadcast = (msg: ExtensionMessage) => void;

export async function handleFromContentScript(
  tabId: number,
  msg: ExtensionMessage,
  broadcast: Broadcast,
): Promise<void> {
  switch (msg.type) {
    case "CAPTURE_APPEND": {
      const { item } = msg.payload as { item: SelectionItem };
      const items = await store.appendCapture(tabId, item);
      broadcast({
        type: "CAPTURE_LIST_UPDATED",
        payload: { tabId, items },
      });
      return;
    }

    case "REPLAY_SEQUENCE_READY":
    case "REPLAY_DECODE_FAILED": {
      // Store so a late-opening panel can re-hydrate.
      await store.setReplaySnapshot(tabId, {
        type: msg.type,
        payload: { ...((msg.payload as object) ?? {}), tabId },
      });
      broadcast({
        type: msg.type,
        payload: { ...((msg.payload as object) ?? {}), tabId },
      });
      return;
    }

    case "REPLAY_DATA_READY": {
      // Transient notice — do not persist, just forward with tab tag.
      broadcast({
        type: msg.type,
        payload: { ...((msg.payload as object) ?? {}), tabId },
      });
      return;
    }

    case "REPLAY_STATE_UPDATE": {
      broadcast({
        type: "REPLAY_STATE_UPDATE",
        payload: { ...((msg.payload as object) ?? {}), tabId },
      });
      return;
    }

    case "REPLAY_CLEARED": {
      await store.setReplaySnapshot(tabId, null);
      broadcast({ type: "REPLAY_CLEARED", payload: { tabId } });
      return;
    }

    case "STORE_SELECTION": {
      // Transient status toast from the content script ("stored", "rejected",
      // "empty"). Re-broadcast with the tab tag so panels bound to this tab
      // can render the status while panels bound to other tabs ignore it.
      const p = (msg.payload as object | undefined) ?? {};
      broadcast({ type: "STORE_SELECTION", payload: { ...p, tabId } });
      return;
    }

    default:
      // Ignore other message types at this layer — some are panel-originated
      // and will arrive via `handleFromPanel`.
      return;
  }
}

export async function handleFromPanel(
  msg: ExtensionMessage,
  broadcast: Broadcast,
): Promise<StateResponse | null> {
  switch (msg.type) {
    case "GET_STATE": {
      const { tabId } = msg.payload as { tabId: number };
      const [captures, replay] = await Promise.all([
        store.getCaptures(tabId),
        store.getReplaySnapshot(tabId),
      ]);
      return { captures, replay };
    }

    case "SET_CAPTURES": {
      const { tabId, items } = msg.payload as { tabId: number; items: SelectionItem[] };
      await store.setCaptures(tabId, items);
      broadcast({ type: "CAPTURE_LIST_UPDATED", payload: { tabId, items } });
      return null;
    }

    default:
      return null;
  }
}
