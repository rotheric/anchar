/**
 * Firefox MV3 background entry point.
 *
 * Since Firefox 102 the `chrome.*` namespace is provided as an alias for
 * `browser.*` so we can share handler logic with Chrome. We keep a separate
 * build target in case future Firefox-only behavior (sidebar_action-specific
 * hooks) needs to diverge.
 */

import { CAPTURE_COMMAND } from "../shared/config.js";
import type { ExtensionMessage } from "../shared/types.js";
import { handleFromContentScript, handleFromPanel } from "./router.js";
import { clearPersistentOnStartup, clearTab } from "./tab-store.js";

// Tab cleanup — Firefox falls back to storage.local (F16) which persists
// across restarts, so this onRemoved hook is what keeps the store bounded
// (Codex F17).
chrome.tabs.onRemoved.addListener((tabId: number) => {
  void clearTab(tabId);
});

// Cross-restart cleanup — onRemoved misses tabs that were still open when the
// browser exited, so their captured text would survive in storage.local and
// could be read back by a new tab reusing the same numeric id. Purge the
// persistent fallback at the start of each browser session. onStartup fires
// only on a real browser launch, not on event-page respawns, so in-session
// captures are never wiped.
chrome.runtime.onStartup.addListener(() => {
  void clearPersistentOnStartup();
});

chrome.commands.onCommand.addListener((command: string) => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tabId = tabs[0]?.id;
    if (tabId === undefined) return;
    if (command === CAPTURE_COMMAND) {
      void chrome.tabs.sendMessage(tabId, { type: "STORE_SELECTION" });
      return;
    }
    if (command === "navigate_presentation_next") {
      void chrome.tabs.sendMessage(tabId, { type: "NAVIGATE_REPLAY_NEXT" });
      return;
    }
    if (command === "navigate_presentation_prev") {
      void chrome.tabs.sendMessage(tabId, { type: "NAVIGATE_REPLAY_PREV" });
    }
  });
});

function broadcast(msg: ExtensionMessage): void {
  void chrome.runtime.sendMessage(msg).catch?.(() => {});
}

chrome.runtime.onMessage.addListener(
  (
    msg: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ): boolean => {
    const tabId = sender.tab?.id;
    if (tabId !== undefined) {
      void handleFromContentScript(tabId, msg, broadcast);
      return false;
    }
    void handleFromPanel(msg, broadcast).then((response) => {
      if (response !== null) sendResponse(response);
      else sendResponse();
    });
    return true;
  },
);
