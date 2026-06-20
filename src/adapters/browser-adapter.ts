/**
 * Thin browser API adapter — resolves chrome.sidePanel (Chrome MV3) vs
 * browser.sidebarAction (Firefox MV3 sidebar_action) at runtime.
 *
 * All extension code that touches browser-specific side panel APIs
 * must go through this adapter so the shared core stays pure TypeScript.
 */

/**
 * Firefox MV3 exposes the WebExtension API as `browser` (not `chrome`).
 * Minimal type declaration — we only need `sidebarAction.open()` here.
 */
declare const browser:
  | {
      sidebarAction?: {
        open(): Promise<void>;
      };
    }
  | undefined;

export interface SidePanelAdapter {
  /** Open the extension side panel for the given tab. */
  open(tabId: number): Promise<void>;
}

/** Chrome adapter — uses chrome.sidePanel.open() (MV3). */
export const chromeAdapter: SidePanelAdapter = {
  async open(tabId: number): Promise<void> {
    await chrome.sidePanel.open({ tabId });
  },
};

/** Firefox adapter — uses browser.sidebarAction.open() (MV3 sidebar_action). */
export const firefoxAdapter: SidePanelAdapter = {
  async open(_tabId: number): Promise<void> {
    // sidebarAction.open() opens the sidebar for the current window; the
    // tabId parameter is ignored (kept on the interface for Chrome parity).
    if (typeof browser === "undefined" || !browser.sidebarAction) return;
    await browser.sidebarAction.open();
  },
};

/**
 * Detect which adapter to use at runtime.
 * In Chrome, `chrome.sidePanel` exists. In Firefox MV3, it does not.
 */
export function detectAdapter(): SidePanelAdapter {
  if (typeof chrome !== "undefined" && "sidePanel" in chrome) {
    return chromeAdapter;
  }
  return firefoxAdapter;
}
