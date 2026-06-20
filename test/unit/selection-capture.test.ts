import { describe, it, expect, beforeEach } from "vitest";
import { buildSelectionItem, resetCaptureCounter } from "../../src/selection-capture/index.js";

describe("buildSelectionItem", () => {
  beforeEach(() => resetCaptureCounter());

  it("returns null for empty string", () => {
    expect(buildSelectionItem("")).toBeNull();
  });

  it("returns null for whitespace-only string", () => {
    expect(buildSelectionItem("   \t\n  ")).toBeNull();
  });

  it("returns a SelectionItem for valid text", () => {
    const item = buildSelectionItem("Hello world");
    expect(item).not.toBeNull();
    expect(item!.selectedTextNormalized).toBe("Hello world");
  });

  it("normalizes whitespace in selectedTextNormalized", () => {
    const item = buildSelectionItem("  foo   bar  ");
    expect(item!.selectedTextNormalized).toBe("foo bar");
  });

  it("sets displayText from normalized text", () => {
    const item = buildSelectionItem("Hello world");
    expect(item!.displayText).toBe("Hello world");
  });

  it("truncates displayText at 80 chars with ellipsis", () => {
    const long = "a".repeat(90);
    const item = buildSelectionItem(long);
    expect(item!.displayText).toHaveLength(80);
    expect(item!.displayText.endsWith("…")).toBe(true);
  });

  it("sets status to 'ready'", () => {
    const item = buildSelectionItem("some text");
    expect(item!.status).toBe("ready");
  });

  it("sets prefixContextNormalized and suffixContextNormalized to empty (stub)", () => {
    const item = buildSelectionItem("some text");
    expect(item!.prefixContextNormalized).toBe("");
    expect(item!.suffixContextNormalized).toBe("");
  });

  it("assigns incrementing captureOrder and userOrder", () => {
    const a = buildSelectionItem("first");
    const b = buildSelectionItem("second");
    const c = buildSelectionItem("third");
    expect(a!.captureOrder).toBe(0);
    expect(b!.captureOrder).toBe(1);
    expect(c!.captureOrder).toBe(2);
    expect(a!.userOrder).toBe(0);
    expect(b!.userOrder).toBe(1);
  });

  it("assigns a non-empty id", () => {
    const item = buildSelectionItem("text");
    expect(item!.id).toBeTruthy();
    expect(typeof item!.id).toBe("string");
  });

  it("assigns unique ids to different items", () => {
    const a = buildSelectionItem("first");
    const b = buildSelectionItem("second");
    expect(a!.id).not.toBe(b!.id);
  });
});
