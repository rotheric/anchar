/**
 * Tab-scoped persistent state for the background worker.
 *
 * Captures and replay snapshots are keyed by tab id. Storage backend is chosen
 * at runtime to stay compatible across targets:
 *   - `chrome.storage.session` preferred — Chrome all versions, Firefox 115+.
 *     Cleared when the browser closes, isolated per extension.
 *   - `chrome.storage.local` fallback — Firefox 112–114 (our declared floor)
 *     does not expose session storage (Codex F16). `local` persists across
 *     browser restarts, so we pair this with explicit tabs.onRemoved cleanup
 *     in the background entry points (Codex F17) to keep state bounded.
 *
 * Codex F9: without persistent storage, keyboard-shortcut captures were lost
 *   when no panel was open.
 * Codex F10: without per-tab keying, captures from tab A could overwrite
 *   tab B's panel.
 * Codex F16: Firefox 112 (declared minimum) lacks storage.session — this
 *   module silently no-opped there until the local-fallback was added.
 *
 * Every function fails closed in contexts that lack both storage areas (e.g.
 * unit tests outside an extension) so the background module stays importable
 * in isolation.
 */

import type { ExtensionMessage, SelectionItem } from "../shared/types.js";

const CAPTURES_PREFIX = "captures_";
const REPLAY_PREFIX = "replay_";
const CAPTURES_KEY = (tabId: number): string => `${CAPTURES_PREFIX}${tabId}`;
const REPLAY_KEY = (tabId: number): string => `${REPLAY_PREFIX}${tabId}`;

interface SessionAreaShape {
  // `null` requests every stored item (chrome.storage convention).
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

interface StorageShape {
  session?: SessionAreaShape;
  local?: SessionAreaShape;
}

function session(): SessionAreaShape | null {
  if (typeof chrome === "undefined") return null;
  const s = (chrome as unknown as { storage?: StorageShape }).storage;
  if (!s) return null;
  // Prefer session storage (ephemeral). Fall back to local for Firefox 112–114.
  return s.session ?? s.local ?? null;
}

/**
 * Returns true when the backing store is `storage.local` — that is, captures
 * are being persisted across browser restarts. Used by integration tests and
 * as a readiness signal for background-startup cleanup routines.
 */
export function isPersistentBackend(): boolean {
  if (typeof chrome === "undefined") return false;
  const s = (chrome as unknown as { storage?: StorageShape }).storage;
  return !s?.session && Boolean(s?.local);
}

export async function getCaptures(tabId: number): Promise<SelectionItem[]> {
  const s = session();
  if (!s) return [];
  const key = CAPTURES_KEY(tabId);
  const got = await s.get(key);
  return (got[key] as SelectionItem[] | undefined) ?? [];
}

export async function setCaptures(tabId: number, items: SelectionItem[]): Promise<void> {
  const s = session();
  if (!s) return;
  await s.set({ [CAPTURES_KEY(tabId)]: items });
}

export async function appendCapture(tabId: number, item: SelectionItem): Promise<SelectionItem[]> {
  const items = await getCaptures(tabId);
  items.push(item);
  await setCaptures(tabId, items);
  return items;
}

export async function getReplaySnapshot(tabId: number): Promise<ExtensionMessage | null> {
  const s = session();
  if (!s) return null;
  const key = REPLAY_KEY(tabId);
  const got = await s.get(key);
  return (got[key] as ExtensionMessage | undefined) ?? null;
}

export async function setReplaySnapshot(
  tabId: number,
  snapshot: ExtensionMessage | null,
): Promise<void> {
  const s = session();
  if (!s) return;
  const key = REPLAY_KEY(tabId);
  if (snapshot === null) {
    await s.remove(key);
  } else {
    await s.set({ [key]: snapshot });
  }
}

export async function clearTab(tabId: number): Promise<void> {
  const s = session();
  if (!s) return;
  await s.remove([CAPTURES_KEY(tabId), REPLAY_KEY(tabId)]);
}

/**
 * Purge every capture/replay key from the persistent fallback backend.
 *
 * Only meaningful on the `storage.local` fallback (Firefox 112–114, where
 * `isPersistentBackend()` is true). `storage.local` survives a browser restart,
 * and the `tabs.onRemoved` cleanup that bounds it does NOT fire if the browser
 * exits with tabs still open. Without this purge, captured selection text could
 * outlive its session and then be read back by a brand-new tab that the browser
 * happens to assign the same numeric id (the Codex F17 cleanup gap) — leaking
 * private text across sessions.
 *
 * Call this once when a new browser session begins (`runtime.onStartup`), never
 * on a mere event-page respawn, so in-session captures are never wiped.
 *
 * No-op on the ephemeral session backend (Chrome, Firefox 115+) and in contexts
 * without storage (unit tests): session storage is already empty after a restart.
 */
export async function clearPersistentOnStartup(): Promise<void> {
  if (!isPersistentBackend()) return;
  const s = session(); // resolves to storage.local here
  if (!s) return;
  const all = await s.get(null);
  const stale = Object.keys(all).filter(
    (k) => k.startsWith(CAPTURES_PREFIX) || k.startsWith(REPLAY_PREFIX),
  );
  if (stale.length > 0) await s.remove(stale);
}
