import { CAPTURE_COMMAND } from "../shared/config.js";
import type { ExtensionMessage } from "../shared/types.js";
import { handleFromContentScript, handleFromPanel } from "./router.js";
import { clearTab } from "./tab-store.js";

// ── Side panel behavior ───────────────────────────────────────────────────────
// Chrome MV3: `side_panel.default_path` in the manifest only defines the
// panel's content. Clicking the toolbar action does nothing unless we
// opt into openPanelOnActionClick (Codex F13). Call it on every service-worker
// startup because settings persist per-extension across SW restarts but re-
// applying is cheap and guards against a fresh profile missing the setting.
interface SidePanelApi {
  setPanelBehavior?(opts: { openPanelOnActionClick: boolean }): Promise<void>;
}
const sidePanel = (chrome as unknown as { sidePanel?: SidePanelApi }).sidePanel;
if (sidePanel?.setPanelBehavior) {
  void sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
    // Older Chromium builds without the API — toolbar click won't open the panel;
    // keyboard shortcut still works and the panel can be opened from the menu.
  });
}

// ── Tab cleanup ───────────────────────────────────────────────────────────────
// Clear per-tab captures and replay snapshots when a tab closes so storage
// does not accumulate indefinitely and stale state cannot surface when a tab
// id is reused (Codex F17). Especially important for the storage.local
// fallback path (F16), where state would otherwise survive browser restarts.
chrome.tabs.onRemoved.addListener((tabId: number) => {
  void clearTab(tabId);
});

// ── Keyboard shortcut ─────────────────────────────────────────────────────────
// Forward the capture command to the active tab's content script.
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

async function setPresentationBadge(tabId: number, active: boolean): Promise<void> {
  if (!chrome.action) return;
  if (active) {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#1e8e3e" }).catch(() => {});
    await chrome.action.setBadgeText({ tabId, text: "✓" }).catch(() => {});
    await chrome.action
      .setTitle({ tabId, title: "URL Highlight Replay — presentation mode active" })
      .catch(() => {});
    return;
  }
  await chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
  await chrome.action.setTitle({ tabId, title: "URL Highlight Replay" }).catch(() => {});
}

// ── Message routing ───────────────────────────────────────────────────────────

function broadcast(msg: ExtensionMessage): void {
  // Send to any listening extension page (side panel). If none listen the
  // promise rejects; we swallow it because the state is already persisted.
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
      if (msg.type === "REPLAY_SEQUENCE_READY") {
        void setPresentationBadge(tabId, true);
      } else if (msg.type === "REPLAY_CLEARED" || msg.type === "REPLAY_DECODE_FAILED") {
        void setPresentationBadge(tabId, false);
      }
      // From a content script
      void handleFromContentScript(tabId, msg, broadcast);
      return false;
    }
    // From an extension page (the panel)
    void handleFromPanel(msg, broadcast).then((response) => {
      if (response !== null) sendResponse(response);
      else sendResponse();
    });
    return true; // keep the message channel open for async sendResponse
  },
);
