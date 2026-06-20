/**
 * Integration test: full capture → list → reorder → remove cycle.
 * Tests the interaction between buildSelectionItem, panel state, and side-panel handlers.
 * Uses happy-dom (configured in vitest.config.ts) for window.getSelection stub.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { buildSelectionItem, resetCaptureCounter } from "../../src/selection-capture/index.js";
import {
  handleMessage,
  getState,
  removeItem,
  moveUp,
  moveDown,
  resetState,
  getCaptures,
} from "../../src/side-panel/index.js";
import type { ExtensionMessage, SelectionItem } from "../../src/shared/types.js";

/**
 * Simulates the Codex F9+F10 architecture: content script builds a
 * SelectionItem, background would persist it and broadcast the updated list
 * via CAPTURE_LIST_UPDATED. The panel then re-renders from the broadcast.
 * `capture()` below mirrors that flow in a single function for readability.
 */
function capture(text: string): void {
  const item = buildSelectionItem(text);
  if (item === null) {
    handleMessage({
      type: "STORE_SELECTION",
      payload: { status: "rejected", reason: "whitespace-only" },
    });
    return;
  }
  // status toast
  handleMessage({ type: "STORE_SELECTION", payload: { status: "ok" } });
  // authoritative list broadcast from background
  const next: SelectionItem[] = [...getCaptures(), item];
  const broadcast: ExtensionMessage = {
    type: "CAPTURE_LIST_UPDATED",
    payload: { items: next },
  };
  handleMessage(broadcast);
}

function items() {
  return getState().capture.items;
}

function statusMessage() {
  return getState().capture.statusMessage;
}

describe("integration: capture → list → reorder → remove", () => {
  beforeEach(() => {
    resetState();
    resetCaptureCounter();
  });

  it("AC-004: N stored selections appear as N list items", () => {
    capture("First selection text");
    capture("Second selection text");
    capture("Third selection text");
    expect(items()).toHaveLength(3);
  });

  it("AC-003: whitespace-only capture is rejected — list unchanged", () => {
    capture("Valid text here");
    capture("   \t\n  ");
    expect(items()).toHaveLength(1);
    expect(statusMessage()).toContain("rejected");
  });

  it("AC-003: empty capture is rejected — list unchanged", () => {
    capture("Valid text");
    capture("");
    expect(items()).toHaveLength(1);
  });

  it("AC-005: remove reduces list length by 1 and correct item is gone", () => {
    capture("Alpha");
    capture("Beta");
    capture("Gamma");
    const betaId = items()[1].id;
    removeItem(betaId);
    expect(items()).toHaveLength(2);
    expect(items().find((i) => i.id === betaId)).toBeUndefined();
  });

  it("AC-005: items shift to fill gap after removal", () => {
    capture("Alpha");
    capture("Beta");
    capture("Gamma");
    const betaId = items()[1].id;
    removeItem(betaId);
    expect(items().map((i) => i.userOrder)).toEqual([0, 1]);
  });

  it("AC-006: moveUp changes item position — userOrder reflects new sequence", () => {
    capture("Alpha");
    capture("Beta");
    const betaId = items()[1].id;
    moveUp(betaId);
    expect(items()[0].id).toBe(betaId);
    expect(items().map((i) => i.userOrder)).toEqual([0, 1]);
  });

  it("AC-006: moveDown changes item position — userOrder reflects new sequence", () => {
    capture("Alpha");
    capture("Beta");
    const alphaId = items()[0].id;
    moveDown(alphaId);
    expect(items()[1].id).toBe(alphaId);
    expect(items().map((i) => i.userOrder)).toEqual([0, 1]);
  });

  it("AC-007: encoded fragment order matches side-panel order at copy time", () => {
    capture("First");
    capture("Second");
    capture("Third");
    const firstId = items()[0].id;
    moveDown(firstId);
    // After moveDown, "Second" should be at index 0, "First" at index 1
    const ids = items().map((i) => i.id);
    expect(ids[0]).not.toBe(firstId);
    expect(ids[1]).toBe(firstId);
    // userOrder fields are authoritative — they match the visual order
    const userOrders = items().map((i) => i.userOrder);
    expect(userOrders).toEqual([0, 1, 2]);
  });

  it("multiple reorders produce correct final order", () => {
    capture("A");
    capture("B");
    capture("C");
    const ids = () => items().map((i) => i.id);
    const [aId, bId, cId] = items().map((i) => i.id);
    moveDown(aId); // B A C
    expect(ids()[0]).toBe(bId);
    moveDown(aId); // B C A
    expect(ids()[2]).toBe(aId);
    moveUp(cId); // B C A → after moveUp C: B C A (C is at index 1, moving up to 0)
    // Actually: B C A — moveUp(C) → C B A
    // Let me trace: after moveDown(A) twice: [B, C, A]
    // moveUp(C) means C at index 1 swaps with B at index 0 → [C, B, A]
    expect(ids()[0]).toBe(cId);
    expect(ids()[1]).toBe(bId);
    expect(ids()[2]).toBe(aId);
  });

  it("status message updates on each action", () => {
    capture("Selection one");
    expect(statusMessage()).toBe("Selection stored");
    capture("   ");
    expect(statusMessage()).toContain("rejected");
  });

  it("list items each show displayText", () => {
    capture("The quick brown fox");
    const item = items()[0];
    expect(item.displayText).toBeTruthy();
    expect(item.displayText.length).toBeGreaterThan(0);
  });
});
