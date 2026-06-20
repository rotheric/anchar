import { describe, it, expect, beforeEach } from "vitest";
import {
  handleMessage,
  getState,
  removeItem,
  moveUp,
  moveDown,
  resetState,
} from "../../src/side-panel/index.js";
import type { ExtensionMessage, SelectionItem } from "../../src/shared/types.js";

function makeItem(id: string): SelectionItem {
  return {
    id,
    displayText: `Item ${id}`,
    selectedTextNormalized: `text ${id}`,
    prefixContextNormalized: "",
    suffixContextNormalized: "",
    captureOrder: 0,
    userOrder: 0,
    status: "ready",
  };
}

/**
 * Codex F9+F10: captures are now persisted by the background worker and
 * broadcast back to the panel via `CAPTURE_LIST_UPDATED`. Tests simulate the
 * same flow by appending to an in-memory list and emitting the updated list
 * through `handleMessage`. The older `STORE_SELECTION` flow (with the item
 * inline on the message) now carries status text only.
 */
function appendAndBroadcast(current: SelectionItem[], item: SelectionItem): SelectionItem[] {
  const next = [...current, item];
  const msg: ExtensionMessage = {
    type: "CAPTURE_LIST_UPDATED",
    payload: { items: next },
  };
  handleMessage(msg);
  return next;
}

function storeStatusMsg(status: "ok" | "rejected" | "empty"): ExtensionMessage {
  return { type: "STORE_SELECTION", payload: { status, reason: "whitespace-only" } };
}

describe("side-panel handleMessage: ok", () => {
  beforeEach(() => resetState());

  it("adds item to list on CAPTURE_LIST_UPDATED broadcast", () => {
    appendAndBroadcast([], makeItem("a"));
    expect(getState().capture.items).toHaveLength(1);
    expect(getState().capture.items[0].id).toBe("a");
  });

  it("sets status to 'Selection stored' on STORE_SELECTION ok", () => {
    handleMessage(storeStatusMsg("ok"));
    expect(getState().capture.statusMessage).toBe("Selection stored");
  });

  it("list grows with each broadcast", () => {
    let items = appendAndBroadcast([], makeItem("a"));
    items = appendAndBroadcast(items, makeItem("b"));
    expect(getState().capture.items).toHaveLength(2);
    expect(items).toHaveLength(2);
  });
});

describe("side-panel handleMessage: rejected", () => {
  beforeEach(() => resetState());

  it("does not add item on rejected status", () => {
    handleMessage(storeStatusMsg("rejected"));
    expect(getState().capture.items).toHaveLength(0);
  });

  it("sets rejection status message", () => {
    handleMessage(storeStatusMsg("rejected"));
    expect(getState().capture.statusMessage).toContain("rejected");
  });
});

describe("side-panel handleMessage: empty", () => {
  beforeEach(() => resetState());

  it("does not add item on empty status", () => {
    handleMessage(storeStatusMsg("empty"));
    expect(getState().capture.items).toHaveLength(0);
  });

  it("sets 'No text selected' status message", () => {
    handleMessage(storeStatusMsg("empty"));
    expect(getState().capture.statusMessage).toContain("No text");
  });
});

describe("side-panel removeItem", () => {
  beforeEach(() => resetState());

  it("removes item by id", () => {
    let items = appendAndBroadcast([], makeItem("a"));
    items = appendAndBroadcast(items, makeItem("b"));
    removeItem("a");
    expect(getState().capture.items).toHaveLength(1);
    expect(getState().capture.items[0].id).toBe("b");
    void items;
  });

  it("removed item's id is absent from list", () => {
    appendAndBroadcast([], makeItem("a"));
    removeItem("a");
    expect(getState().capture.items.find((i) => i.id === "a")).toBeUndefined();
  });
});

describe("side-panel reorder", () => {
  beforeEach(() => resetState());

  it("moveUp changes position", () => {
    let items = appendAndBroadcast([], makeItem("a"));
    items = appendAndBroadcast(items, makeItem("b"));
    moveUp("b");
    expect(getState().capture.items.map((i) => i.id)).toEqual(["b", "a"]);
    void items;
  });

  it("moveDown changes position", () => {
    let items = appendAndBroadcast([], makeItem("a"));
    items = appendAndBroadcast(items, makeItem("b"));
    moveDown("a");
    expect(getState().capture.items.map((i) => i.id)).toEqual(["b", "a"]);
    void items;
  });

  it("userOrder fields reflect new order after moveUp", () => {
    let items = appendAndBroadcast([], makeItem("a"));
    items = appendAndBroadcast(items, makeItem("b"));
    moveUp("b");
    expect(getState().capture.items[0].userOrder).toBe(0);
    expect(getState().capture.items[1].userOrder).toBe(1);
    void items;
  });
});
