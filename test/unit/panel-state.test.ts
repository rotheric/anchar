import { describe, it, expect } from "vitest";
import { initialState, reduce } from "../../src/panel-state/index.js";
import type { SelectionItem } from "../../src/shared/types.js";

function makeItem(id: string, userOrder: number): SelectionItem {
  return {
    id,
    displayText: `Item ${id}`,
    selectedTextNormalized: `text ${id}`,
    prefixContextNormalized: "",
    suffixContextNormalized: "",
    captureOrder: userOrder,
    userOrder,
    status: "ready",
  };
}

describe("panel state: ADD", () => {
  it("starts with empty items", () => {
    expect(initialState().items).toHaveLength(0);
  });

  it("adds a single item", () => {
    const s = reduce(initialState(), { type: "ADD", item: makeItem("a", 0) });
    expect(s.items).toHaveLength(1);
    expect(s.items[0].id).toBe("a");
  });

  it("adds multiple items in order", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "ADD", item: makeItem("c", 2) });
    expect(s.items).toHaveLength(3);
    expect(s.items.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("assigns userOrder sequentially on add", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    expect(s.items[0].userOrder).toBe(0);
    expect(s.items[1].userOrder).toBe(1);
  });
});

describe("panel state: REMOVE", () => {
  it("removes item by id", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "REMOVE", id: "a" });
    expect(s.items).toHaveLength(1);
    expect(s.items[0].id).toBe("b");
  });

  it("reassigns userOrder after removal", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "ADD", item: makeItem("c", 2) });
    s = reduce(s, { type: "REMOVE", id: "b" });
    expect(s.items.map((i) => i.userOrder)).toEqual([0, 1]);
    expect(s.items.map((i) => i.id)).toEqual(["a", "c"]);
  });

  it("removing nonexistent id leaves state unchanged", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    const before = s.items.length;
    s = reduce(s, { type: "REMOVE", id: "nonexistent" });
    expect(s.items).toHaveLength(before);
  });

  it("list length decreases by 1", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "REMOVE", id: "a" });
    expect(s.items).toHaveLength(1);
  });
});

describe("panel state: MOVE_UP", () => {
  it("moves item up by one position", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "ADD", item: makeItem("c", 2) });
    s = reduce(s, { type: "MOVE_UP", id: "b" });
    expect(s.items.map((i) => i.id)).toEqual(["b", "a", "c"]);
  });

  it("updates userOrder fields after move-up", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "MOVE_UP", id: "b" });
    expect(s.items[0].userOrder).toBe(0);
    expect(s.items[1].userOrder).toBe(1);
  });

  it("does nothing when item is already first", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "MOVE_UP", id: "a" });
    expect(s.items.map((i) => i.id)).toEqual(["a", "b"]);
  });
});

describe("panel state: MOVE_DOWN", () => {
  it("moves item down by one position", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "ADD", item: makeItem("c", 2) });
    s = reduce(s, { type: "MOVE_DOWN", id: "b" });
    expect(s.items.map((i) => i.id)).toEqual(["a", "c", "b"]);
  });

  it("updates userOrder fields after move-down", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "MOVE_DOWN", id: "a" });
    expect(s.items[0].id).toBe("b");
    expect(s.items[0].userOrder).toBe(0);
    expect(s.items[1].id).toBe("a");
    expect(s.items[1].userOrder).toBe(1);
  });

  it("does nothing when item is already last", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    s = reduce(s, { type: "ADD", item: makeItem("b", 1) });
    s = reduce(s, { type: "MOVE_DOWN", id: "b" });
    expect(s.items.map((i) => i.id)).toEqual(["a", "b"]);
  });
});

describe("panel state: SET_STATUS", () => {
  it("sets status message", () => {
    const s = reduce(initialState(), { type: "SET_STATUS", message: "Selection stored" });
    expect(s.statusMessage).toBe("Selection stored");
  });

  it("overwrites previous status", () => {
    let s = reduce(initialState(), { type: "SET_STATUS", message: "first" });
    s = reduce(s, { type: "SET_STATUS", message: "second" });
    expect(s.statusMessage).toBe("second");
  });
});

describe("panel state: immutability", () => {
  it("ADD does not mutate the original state", () => {
    const original = initialState();
    reduce(original, { type: "ADD", item: makeItem("a", 0) });
    expect(original.items).toHaveLength(0);
  });

  it("REMOVE does not mutate the original state", () => {
    let s = initialState();
    s = reduce(s, { type: "ADD", item: makeItem("a", 0) });
    const before = s;
    reduce(s, { type: "REMOVE", id: "a" });
    expect(before.items).toHaveLength(1);
  });
});
