/**
 * Side panel DOM wiring — loaded via <script type="module"> in side-panel.html.
 * Bridges the state module to the HTML buttons and list.
 */

import {
  onStateChange,
  getState,
  getCaptures,
  removeItem,
  moveUp,
  moveDown,
  replayNext,
  replayPrev,
  isPrevButtonDisabled,
  isNextButtonDisabled,
  isZeroMatch,
  setCopyStatus,
  handleMessage,
  setActiveTabId,
  hydrateFromBackground,
} from "./index.js";
import type { ExtensionMessage } from "../shared/types.js";
import { toUrlFragment } from "../encoder/index.js";
import type { FullPanelState } from "./index.js";

/**
 * `chrome` is only present when the script runs as an MV3 extension page.
 * Every top-level access goes through this guard so the built bundle can be
 * loaded in a plain browser (what the Firefox smoke test actually does) without
 * throwing `chrome is not defined` (Codex F8).
 *
 * `chrome` is declared globally via `@types/chrome`; we shadow it here with a
 * safe local binding that TypeScript allows us to narrow.
 */
const _chrome: typeof chrome | undefined = typeof chrome !== "undefined" ? chrome : undefined;

// ── DOM refs ──────────────────────────────────────────────────────────────────

const elStatus = document.getElementById("status")!;
const elReplayStatus = document.getElementById("replay-status")!;
const elNav = document.getElementById("nav")!;
const elBtnPrev = document.getElementById("btn-prev") as HTMLButtonElement;
const elBtnNext = document.getElementById("btn-next") as HTMLButtonElement;
const elItems = document.getElementById("items")!;
const elBtnCopy = document.getElementById("btn-copy") as HTMLButtonElement;
const elCopyStatus = document.getElementById("copy-status")!;

type QueryTab = {
  id?: number;
  url?: string;
  active?: boolean;
  lastAccessed?: number;
};

type BrowserWindowWithTabs = chrome.windows.Window & {
  tabs?: QueryTab[];
};

// ── Render ────────────────────────────────────────────────────────────────────

function render(state: FullPanelState): void {
  elStatus.textContent = state.capture.statusMessage;
  elReplayStatus.textContent = state.replayStatus;

  // Nav visibility — hide entirely when zero-match or no replay
  const showNav = state.replay !== null && !isZeroMatch();
  elNav.style.display = showNav ? "flex" : "none";
  elBtnPrev.disabled = isPrevButtonDisabled();
  elBtnNext.disabled = isNextButtonDisabled();

  // Items list
  elItems.innerHTML = "";
  for (const item of state.capture.items) {
    const li = document.createElement("li");
    li.setAttribute("data-id", item.id);

    const span = document.createElement("span");
    span.className = "text";
    span.textContent = item.displayText;
    span.title = item.displayText;

    const btnUp = document.createElement("button");
    btnUp.textContent = "↑";
    btnUp.setAttribute("aria-label", `Move "${item.displayText}" up`);
    btnUp.addEventListener("click", () => {
      moveUp(item.id);
      syncCapturesToBackground();
    });

    const btnDown = document.createElement("button");
    btnDown.textContent = "↓";
    btnDown.setAttribute("aria-label", `Move "${item.displayText}" down`);
    btnDown.addEventListener("click", () => {
      moveDown(item.id);
      syncCapturesToBackground();
    });

    const btnRemove = document.createElement("button");
    btnRemove.textContent = "✕";
    btnRemove.setAttribute("aria-label", `Remove "${item.displayText}"`);
    btnRemove.addEventListener("click", () => {
      removeItem(item.id);
      syncCapturesToBackground();
    });

    li.append(btnUp, btnDown, span, btnRemove);
    elItems.appendChild(li);
  }

  elCopyStatus.textContent = state.copyStatus;
}

// ── Button handlers ───────────────────────────────────────────────────────────

function sendActiveTab(message: unknown): void {
  if (!_chrome?.tabs) return;
  if (_activeTabId !== null) {
    void _chrome.tabs.sendMessage(_activeTabId, message).catch?.(() => {});
    return;
  }
  findLikelyContentTab((tab) => {
    const tabId = tab?.id;
    if (tabId !== undefined) void _chrome.tabs.sendMessage(tabId, message).catch?.(() => {});
  });
}

/** Push the current capture list to the background so it survives panel close. */
function syncCapturesToBackground(): void {
  if (!_chrome?.runtime) return;
  const tabId = _activeTabId;
  if (tabId === null) return;
  void _chrome.runtime.sendMessage({
    type: "SET_CAPTURES",
    payload: { tabId, items: [...getCaptures()] },
  });
}

elBtnPrev.addEventListener("click", () => {
  // Navigate the panel's local state for snappy button feedback, and tell the
  // content script to step backward so it computes the matching slide/phase
  // (spotlight ↔ reveal) itself. The content script echoes REPLAY_STATE_UPDATE
  // back, keeping both copies in lockstep.
  const idx = replayPrev();
  if (idx !== null) sendActiveTab({ type: "NAVIGATE_REPLAY_PREV" });
});

elBtnNext.addEventListener("click", () => {
  const idx = replayNext();
  if (idx !== null) sendActiveTab({ type: "NAVIGATE_REPLAY_NEXT" });
});

async function copyCurrentSelectionsToClipboard(): Promise<void> {
  const state = getState();
  const items = state.capture.items;
  if (items.length === 0) {
    setCopyStatus("No selections to copy");
    return;
  }
  // tabUrl param allows e2e tests to inject the page URL when panel runs standalone
  const paramUrl = new URLSearchParams(location.search).get("tabUrl");
  let url = paramUrl ?? "";
  if (!url && _chrome?.tabs?.get && _activeTabId !== null) {
    try {
      url = (await _chrome.tabs.get(_activeTabId)).url ?? "";
    } catch {
      url = "";
    }
  }
  if (!url && _chrome?.tabs) {
    url = (await getLikelyContentTab())?.url ?? "";
  }
  if (!url) {
    setCopyStatus("Could not read tab URL");
    return;
  }
  const result = toUrlFragment([...items], url);
  if (!result.ok) {
    setCopyStatus(result.error === "too_large" ? "URL too large to copy" : "Nothing to copy");
    return;
  }
  try {
    await navigator.clipboard.writeText(result.url);
    setCopyStatus("URL copied!");
  } catch {
    setCopyStatus("Copy failed — clipboard access denied");
  }
}

// addEventListener expects a void-returning handler; keep the promise internal.
elBtnCopy.addEventListener("click", () => {
  void copyCurrentSelectionsToClipboard();
});

// ── Capture button ────────────────────────────────────────────────────────────

const elBtnCapture = document.getElementById("btn-capture") as HTMLButtonElement | null;
if (elBtnCapture) {
  elBtnCapture.addEventListener("click", () => {
    sendActiveTab({ type: "STORE_SELECTION" });
  });
}

// ── Runtime message listener ──────────────────────────────────────────────────

if (_chrome?.runtime?.onMessage) {
  _chrome.runtime.onMessage.addListener((msg: unknown) => {
    handleMessage(msg as Parameters<typeof handleMessage>[0]);
  });
}

// ── State subscription ────────────────────────────────────────────────────────

onStateChange(render);
render(getState());

// ── Bind to active tab and hydrate from background ────────────────────────────
// A panel opened after the keyboard shortcut fires (or after navigation to a
// page with an extension fragment) needs to pull previously-stored captures
// and replay snapshots rather than start empty. Background keeps this state
// per-tab in chrome.storage.session (Codex F9+F10).
let _activeTabId: number | null = null;

function isOwnExtensionUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url.startsWith(`${location.origin}/`) || url === location.origin;
}

function isSupportedContentUrl(url: string | undefined): boolean {
  return typeof url === "string" && /^(https?):\/\//.test(url);
}

function chooseLikelyContentTab(tabs: QueryTab[], ownTabId?: number): QueryTab | undefined {
  const candidates = tabs.filter(
    (tab) =>
      typeof tab.id === "number" &&
      tab.id !== ownTabId &&
      !isOwnExtensionUrl(tab.url) &&
      !(typeof tab.url === "string" && tab.url.startsWith("chrome-extension://")),
  );

  const buckets = [
    candidates.filter((tab) => tab.active && isSupportedContentUrl(tab.url)),
    candidates.filter((tab) => tab.active),
    candidates.filter((tab) => isSupportedContentUrl(tab.url)),
    candidates,
  ];

  for (const bucket of buckets) {
    const best = bucket.slice().sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
    if (best) return best;
  }

  return undefined;
}

function withOwnTabId(callback: (ownTabId: number | undefined) => void): void {
  if (!_chrome?.tabs?.getCurrent) {
    callback(undefined);
    return;
  }
  _chrome.tabs.getCurrent((tab) => {
    callback(tab?.id);
  });
}

function findLikelyContentTab(callback: (tab: QueryTab | undefined) => void): void {
  if (!_chrome?.tabs) {
    callback(undefined);
    return;
  }

  withOwnTabId((ownTabId) => {
    if (_chrome?.windows?.getLastFocused) {
      _chrome.windows.getLastFocused(
        { populate: true, windowTypes: ["normal"] },
        (win: BrowserWindowWithTabs) => {
          const fromWindow = chooseLikelyContentTab(win?.tabs ?? [], ownTabId);
          if (fromWindow) {
            callback(fromWindow);
            return;
          }

          _chrome.tabs.query({ lastFocusedWindow: true }, (tabs: QueryTab[]) => {
            callback(chooseLikelyContentTab(tabs, ownTabId));
          });
        },
      );
      return;
    }

    _chrome.tabs.query({ lastFocusedWindow: true }, (tabs: QueryTab[]) => {
      callback(chooseLikelyContentTab(tabs, ownTabId));
    });
  });
}

function getLikelyContentTab(): Promise<QueryTab | undefined> {
  return new Promise((resolve) => {
    findLikelyContentTab(resolve);
  });
}

/**
 * In a real browser the panel opens alongside the active tab and
 * `chrome.tabs.query({active, lastFocusedWindow})` returns that tab's id. But when
 * the panel is loaded as its own tab (e2e tests, Firefox sidebar in certain
 * configurations, standalone debugging) that query returns the panel's own
 * id and tab-scoped filtering would drop every real update.
 *
 * Resolution order (first match wins):
 *  1. Explicit `?tabId=` query param — tests pass a known content tab id.
 *  2. `?tabUrl=` query param — scan all tabs for one whose URL matches and
 *     adopt that tab id. Lets e2e tests open a hydration-accurate panel
 *     without needing to know the tab id up front (Codex F18).
 *  3. Likely supported content tab in the last-focused window — the production
 *     MV3 side-panel path. This excludes the extension page itself when the
 *     panel is loaded as a tab during tests/debugging.
 */
function resolveTargetTabId(callback: (id: number | undefined) => void): void {
  const params = new URLSearchParams(location.search);
  const paramTabId = params.get("tabId");
  if (paramTabId !== null) {
    const n = Number.parseInt(paramTabId, 10);
    callback(Number.isFinite(n) ? n : undefined);
    return;
  }
  if (!_chrome?.tabs) {
    callback(undefined);
    return;
  }
  const paramTabUrl = params.get("tabUrl");
  if (paramTabUrl !== null) {
    _chrome.tabs.query({}, (tabs: QueryTab[]) => {
      const match = tabs.find(
        (t) =>
          t.url === paramTabUrl ||
          (t.url !== undefined && paramTabUrl !== "" && t.url.startsWith(paramTabUrl)),
      );
      callback(match?.id);
    });
    return;
  }
  findLikelyContentTab((tab) => {
    callback(tab?.id);
  });
}

const _hasTestTabUrl = new URLSearchParams(location.search).has("tabUrl");
const _hasTestTabId = new URLSearchParams(location.search).has("tabId");

if (_chrome?.tabs || _hasTestTabId) {
  resolveTargetTabId((tabId) => {
    if (tabId === undefined) {
      // Fallback: leave unbound so untagged messages still come through in
      // tests that don't expose a matching tab. Production should always
      // resolve to an active content tab.
      if (_hasTestTabUrl) setActiveTabId(null);
      return;
    }

    _activeTabId = tabId;
    setActiveTabId(tabId);

    // Ask background for stored state for this tab, then hydrate.
    if (_chrome?.runtime?.sendMessage) {
      void _chrome.runtime
        .sendMessage({ type: "GET_STATE", payload: { tabId } })
        .then((response: unknown) => {
          if (!response || typeof response !== "object") return;
          const r = response as {
            captures?: Parameters<typeof hydrateFromBackground>[0]["captures"];
            replay?: ExtensionMessage | null;
          };
          hydrateFromBackground({
            captures: r.captures ?? [],
            replay: r.replay ?? null,
          });
        })
        .catch(() => {
          // Background not listening (unit tests, dev). Ignore.
        });
    }

    // Also ask content script to replay its cached snapshot, in case background
    // state is empty (e.g. after service-worker restart) but content script
    // still holds the snapshot.
    if (_chrome?.tabs) {
      try {
        void _chrome.tabs.sendMessage(tabId, { type: "GET_REPLAY_STATE" });
      } catch {
        // No content script yet (unsupported page) — ignore.
      }
    }
  });
}
