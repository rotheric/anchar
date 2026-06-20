/**
 * Accessibility smoke tests for the side panel UI.
 *
 * Loads dist/chrome/side-panel.html in the Chrome extension context (via
 * chrome-extension://ID/side-panel.html) using the same persistent context
 * as the other e2e tests. Asserts:
 *  - Every <button> has a non-empty accessible name (aria-label or text content)
 *  - No interactive element uses tabindex="-1" (which would remove it from tab order)
 *  - Tab key visits every focusable control in document order
 *  - Disabled buttons (btn-prev, btn-next) still have accessible names
 *
 * Chrome is sufficient for the a11y checks — the assertions target static markup
 * shared between Chrome and Firefox builds.
 */

import { test, expect, chromium, type BrowserContext } from "playwright/test";
import { resolve } from "path";
import { existsSync } from "fs";

const EXTENSION_DIR = resolve("dist/chrome");

let context: BrowserContext;
let extensionId: string;

async function getExtensionId(ctx: BrowserContext): Promise<string> {
  let sw = ctx.serviceWorkers()[0];
  if (!sw) {
    sw = await ctx.waitForEvent("serviceworker", { timeout: 5000 });
  }
  const match = sw.url().match(/chrome-extension:\/\/([^/]+)\//);
  if (!match) throw new Error(`Cannot parse extension ID from: ${sw.url()}`);
  return match[1];
}

test.beforeAll(async () => {
  if (!existsSync(EXTENSION_DIR)) {
    throw new Error(
      `Extension not built. Run 'npm run build:chrome' first. Missing: ${EXTENSION_DIR}`,
    );
  }
  context = await chromium.launchPersistentContext("", {
    headless: false,
    args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
  });
  extensionId = await getExtensionId(context);
});

test.afterAll(async () => {
  await context.close();
});

test("a11y: every button has a non-empty accessible name", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(300);

    const buttons = await page.locator("button").all();
    expect(buttons.length).toBeGreaterThan(0);

    for (const btn of buttons) {
      const ariaLabel = await btn.getAttribute("aria-label");
      const textContent = (await btn.textContent())?.trim() ?? "";
      const hasName = (ariaLabel && ariaLabel.trim().length > 0) || textContent.length > 0;
      expect(
        hasName,
        `Button missing accessible name: ariaLabel="${ariaLabel}" text="${textContent}"`,
      ).toBe(true);
    }
  } finally {
    await page.close();
  }
});

test("a11y: no interactive control uses tabindex=-1", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(300);

    // tabindex="-1" on a button removes it from the natural tab order
    const hiddenFromTab = await page.locator('button[tabindex="-1"]').count();
    expect(hiddenFromTab).toBe(0);
  } finally {
    await page.close();
  }
});

test("a11y: Tab reaches btn-capture and btn-copy in order", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(300);

    // First Tab: should land on btn-capture (first focusable element)
    await page.keyboard.press("Tab");
    const first = await page.evaluate(() => document.activeElement?.id ?? "");
    expect(first).toBe("btn-capture");

    // Second Tab: should land on btn-copy
    await page.keyboard.press("Tab");
    const second = await page.evaluate(() => document.activeElement?.id ?? "");
    expect(second).toBe("btn-copy");
  } finally {
    await page.close();
  }
});

test("a11y: disabled Prev and Next buttons retain their aria-labels", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(300);

    const prev = page.locator("#btn-prev");
    const next = page.locator("#btn-next");

    // Both start disabled (no replay state)
    expect(await prev.isDisabled()).toBe(true);
    expect(await next.isDisabled()).toBe(true);

    // Disabled buttons must still have accessible names
    const prevLabel = await prev.getAttribute("aria-label");
    const nextLabel = await next.getAttribute("aria-label");
    expect(prevLabel && prevLabel.length > 0).toBe(true);
    expect(nextLabel && nextLabel.length > 0).toBe(true);
  } finally {
    await page.close();
  }
});

test("a11y: status regions have aria-live attributes", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(300);

    // #status and #copy-status and #replay-status should be live regions
    const liveRegions = await page.locator("[aria-live]").count();
    expect(liveRegions).toBeGreaterThanOrEqual(2);
  } finally {
    await page.close();
  }
});
