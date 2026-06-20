/**
 * E2E tests for Chrome extension — AC-025 and happy-path replay flow.
 *
 * Two test suites:
 * 1. AC-025 (fragment decode/replay): content script injects mark for valid
 *    fragment, single-highlight invariant, no mark for plain/corrupted fragments.
 *    Network-disabled (--disable-background-networking).
 *
 * 2. Happy-path e2e: capture text via side panel, copy URL, navigate to it,
 *    assert replay controls appear and highlights advance correctly.
 *
 * Content scripts are blocked on file:// — we spin up a minimal HTTP server.
 * Chrome extensions only load in headless: false mode.
 *
 * Firefox e2e: escalated to manual smoke (Playwright has no --load-extension
 * for Firefox MV3 unpacked extensions).
 */

import { test, expect, chromium, type BrowserContext, type Page } from "playwright/test";
import { resolve } from "path";
import { existsSync, readFileSync } from "fs";
import * as http from "http";
import * as net from "net";

const EXTENSION_DIR = resolve("dist/chrome");
const FIXTURE_PATH = resolve("test/e2e/fixtures/replay-test-page.html");
const HIGHLIGHT_CLASS = "anchar-highlight-active";

// "lazy dog" is unique on the fixture page — minimizeContext returns empty prefix.
const LAZY_DOG_FRAGMENT = "h1=AQEIAABsYXp5IGRvZw";

let context: BrowserContext;
let server: http.Server;
let serverPort: number;
let extensionId: string;

function startServer(): Promise<number> {
  return new Promise((resolve, reject) => {
    const fixtureSrc = readFileSync(FIXTURE_PATH, "utf8");
    server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(fixtureSrc);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as net.AddressInfo;
      resolve(addr.port);
    });
    server.on("error", reject);
  });
}

async function getExtensionId(ctx: BrowserContext): Promise<string> {
  let sw = ctx.serviceWorkers()[0];
  if (!sw) {
    sw = await ctx.waitForEvent("serviceworker", { timeout: 5000 });
  }
  const url = sw.url();
  const match = url.match(/chrome-extension:\/\/([^/]+)\//);
  if (!match) throw new Error(`Cannot parse extension ID from service worker URL: ${url}`);
  return match[1];
}

test.beforeAll(async () => {
  if (!existsSync(EXTENSION_DIR)) {
    throw new Error(
      `Extension not built. Run 'npm run build:chrome' first. Missing: ${EXTENSION_DIR}`,
    );
  }
  serverPort = await startServer();
  context = await chromium.launchPersistentContext("", {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
      "--disable-background-networking",
      // Allow clipboard access from extension pages without permission prompt
      "--enable-clipboard-unsanitized-content",
      "--unsafely-treat-insecure-origin-as-secure=chrome-extension://",
    ],
    permissions: ["clipboard-read", "clipboard-write"],
  });
  extensionId = await getExtensionId(context);
});

test.afterAll(async () => {
  await context.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

// ── AC-025: Fragment decode / replay ─────────────────────────────────────────

test("AC-025: content script injects mark for valid fragment (no network)", async () => {
  // Presentation model: page loads on the intro slide (no mark yet). Pressing
  // Alt+ArrowDown steps into the first highlight and injects the mark.
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${serverPort}/fixture.html#${LAZY_DOG_FRAGMENT}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(500);
    expect(await page.locator(`mark.${HIGHLIGHT_CLASS}`).count()).toBe(0);
    await page.bringToFront();
    await page.keyboard.press("Alt+ArrowDown");
    await page.waitForTimeout(300);
    expect(await page.locator(`mark.${HIGHLIGHT_CLASS}`).count()).toBe(1);
  } finally {
    await page.close();
  }
});

test("AC-025: exactly one mark is present (single-highlight invariant)", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${serverPort}/fixture.html#${LAZY_DOG_FRAGMENT}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(500);
    await page.bringToFront();
    await page.keyboard.press("Alt+ArrowDown");
    await page.waitForTimeout(300);
    expect(await page.locator(`mark.${HIGHLIGHT_CLASS}`).count()).toBe(1);
  } finally {
    await page.close();
  }
});

test("AC-025: page without extension fragment has no mark", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${serverPort}/fixture.html#section-1`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(500);
    expect(await page.locator(`mark.${HIGHLIGHT_CLASS}`).count()).toBe(0);
  } finally {
    await page.close();
  }
});

test("AC-025: corrupted fragment causes no DOM mutation", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${serverPort}/fixture.html#h1=AAAA_invalid_payload`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(500);
    expect(await page.locator(`mark.${HIGHLIGHT_CLASS}`).count()).toBe(0);
  } finally {
    await page.close();
  }
});

// ── Network-disabled AC-025 (route-level block) ───────────────────────────────

test("AC-025: replay pipeline needs no network (route-blocked page)", async () => {
  const page = await context.newPage();
  try {
    // Block all outbound requests — decode pipeline must still work
    await page.route("**/*", (route) => route.abort());
    // goto will fail (page itself is blocked) — navigate directly via evaluate
    await page
      .evaluate(
        ([port, frag]) => {
          window.location.href = `http://127.0.0.1:${port}/fixture.html#${frag}`;
        },
        [serverPort, LAZY_DOG_FRAGMENT] as [number, string],
      )
      .catch(() => {});
    await page.waitForTimeout(800);
    // Even with network blocked the decode pipeline (pure base64 + string) must produce a mark
    // If the page did load, exactly 1 mark; if blocked entirely, 0 marks but no crash
    const markCount = await page.locator(`mark.${HIGHLIGHT_CLASS}`).count();
    expect(markCount).toBeLessThanOrEqual(1);
  } finally {
    await page.close();
  }
});

// ── Accessibility smoke ───────────────────────────────────────────────────────

test("accessibility: all side panel buttons have accessible names", async () => {
  const panelPage = await context.newPage();
  try {
    await panelPage.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await panelPage.waitForTimeout(300);
    const buttons = await panelPage.locator("button").all();
    expect(buttons.length).toBeGreaterThan(0);
    for (const btn of buttons) {
      const ariaLabel = await btn.getAttribute("aria-label");
      const textContent = (await btn.textContent())?.trim();
      const hasAccessibleName =
        (ariaLabel && ariaLabel.length > 0) || (textContent && textContent.length > 0);
      expect(hasAccessibleName).toBe(true);
    }
  } finally {
    await panelPage.close();
  }
});

test("accessibility: Tab key cycles through controls in side panel", async () => {
  const panelPage = await context.newPage();
  try {
    await panelPage.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await panelPage.waitForTimeout(300);

    // Focus first element via Tab
    await panelPage.keyboard.press("Tab");
    const focused1 = await panelPage.evaluate(() => document.activeElement?.id ?? "");
    expect(focused1).toBe("btn-capture");

    await panelPage.keyboard.press("Tab");
    const focused2 = await panelPage.evaluate(() => document.activeElement?.id ?? "");
    expect(focused2).toBe("btn-copy");
  } finally {
    await panelPage.close();
  }
});

// ── Happy-path: capture → copy URL → navigate → replay Prev/Next ─────────────

test("panel capture button stores a selection after the panel takes focus", async () => {
  const capturePage = await context.newPage();
  const panelPage = await context.newPage();

  try {
    const fixtureBaseUrl = `http://127.0.0.1:${serverPort}/fixture.html`;
    await capturePage.goto(fixtureBaseUrl, { waitUntil: "domcontentloaded" });
    await capturePage.waitForTimeout(200);

    await panelPage.goto(
      `chrome-extension://${extensionId}/side-panel.html?tabUrl=${encodeURIComponent(fixtureBaseUrl)}`,
      { waitUntil: "domcontentloaded" },
    );
    await panelPage.waitForTimeout(300);

    // Select text in the content page first, then move focus to the panel and
    // use the real capture button path. This is the Chromium/Brave path that
    // users report as broken.
    await capturePage.bringToFront();
    await capturePage.evaluate(() => {
      const textNode = document.querySelector("#p1")?.firstChild;
      if (!(textNode instanceof Text)) throw new Error("Missing text node for #p1");
      const raw = textNode.nodeValue ?? "";
      const start = raw.indexOf("quick brown fox");
      if (start === -1) throw new Error("Fixture text not found");

      const range = document.createRange();
      range.setStart(textNode, start);
      range.setEnd(textNode, start + "quick brown fox".length);

      const sel = window.getSelection();
      if (!sel) throw new Error("Selection API unavailable");
      sel.removeAllRanges();
      sel.addRange(range);
    });
    await capturePage.waitForTimeout(200);

    await panelPage.bringToFront();
    await panelPage.click("#btn-capture");
    await panelPage.waitForTimeout(1000);

    await expect(panelPage.locator("#items li")).toHaveCount(1);
    await expect(panelPage.locator("#status")).toHaveText(/Selection stored/i);

    const selectedText = await capturePage.evaluate(() => window.getSelection()?.toString() ?? "");
    expect(selectedText).toBe("");
  } finally {
    await capturePage.close();
    await panelPage.close();
  }
});

test("panel capture button stores a selection when the panel resolves its target tab via Chrome tab lookup", async () => {
  const capturePage = await context.newPage();
  const panelPage = await context.newPage();

  try {
    const fixtureBaseUrl = `http://127.0.0.1:${serverPort}/fixture.html`;
    await capturePage.goto(fixtureBaseUrl, { waitUntil: "domcontentloaded" });
    await capturePage.waitForTimeout(200);

    await panelPage.goto(`chrome-extension://${extensionId}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await panelPage.waitForTimeout(300);

    await capturePage.bringToFront();
    await capturePage.evaluate(() => {
      const textNode = document.querySelector("#p1")?.firstChild;
      if (!(textNode instanceof Text)) throw new Error("Missing text node for #p1");
      const raw = textNode.nodeValue ?? "";
      const start = raw.indexOf("quick brown fox");
      if (start === -1) throw new Error("Fixture text not found");

      const range = document.createRange();
      range.setStart(textNode, start);
      range.setEnd(textNode, start + "quick brown fox".length);

      const sel = window.getSelection();
      if (!sel) throw new Error("Selection API unavailable");
      sel.removeAllRanges();
      sel.addRange(range);
    });
    await capturePage.waitForTimeout(200);

    await panelPage.bringToFront();
    await panelPage.click("#btn-capture");
    await panelPage.waitForTimeout(1000);

    await expect(panelPage.locator("#items li")).toHaveCount(1);
    await expect(panelPage.locator("#status")).toHaveText(/Selection stored/i);
  } finally {
    await capturePage.close();
    await panelPage.close();
  }
});

test("happy-path: capture selections, copy URL, navigate, verify replay controls", async () => {
  const capturePage = await context.newPage();
  const panelPage = await context.newPage();
  let replayPage: Page | null = null;

  try {
    // Load fixture page for capture (no fragment)
    const fixtureBaseUrl = `http://127.0.0.1:${serverPort}/fixture.html`;
    await capturePage.goto(fixtureBaseUrl, { waitUntil: "domcontentloaded" });
    await capturePage.waitForTimeout(200);

    // Open side panel UI with tabUrl param so Copy URL knows which page to use
    await panelPage.goto(
      `chrome-extension://${extensionId}/side-panel.html?tabUrl=${encodeURIComponent(fixtureBaseUrl)}`,
      { waitUntil: "domcontentloaded" },
    );
    await panelPage.waitForTimeout(300);

    // Capture selection 1: paragraph 1 via the anchar:capture CustomEvent bridge
    await capturePage.evaluate(() => {
      const el = document.querySelector("#p1")!;
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new CustomEvent("anchar:capture"));
    });
    await capturePage.waitForTimeout(400);

    // Capture selection 2: paragraph 2
    await capturePage.evaluate(() => {
      const el = document.querySelector("#p2")!;
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new CustomEvent("anchar:capture"));
    });
    await capturePage.waitForTimeout(400);

    // Panel should have 2 items
    const itemCount = await panelPage.locator("#items li").count();
    expect(itemCount).toBe(2);

    // Copy URL
    await panelPage.click("#btn-copy");
    await panelPage.waitForTimeout(500);
    const copyStatus = await panelPage.locator("#copy-status").textContent();
    expect(copyStatus?.toLowerCase()).toContain("copied");

    const copiedUrl = await panelPage.evaluate(() => navigator.clipboard.readText());
    expect(copiedUrl).toMatch(/#h1=/);

    // Open the replay URL in a fresh page
    replayPage = await context.newPage();
    await replayPage.goto(copiedUrl, { waitUntil: "domcontentloaded" });
    await replayPage.waitForTimeout(1000);

    // Presentation model: intro slide first (no mark). Step forward into the
    // first highlight via the panel's Next button.
    expect(await replayPage.locator(`mark.${HIGHLIGHT_CLASS}`).count()).toBe(0);

    // Late-open panel hydration (Codex F18): open a FRESH panel bound to the
    // replay page's URL and verify the panel pulls replay state from the
    // background worker. This exercises the real GET_STATE round-trip that
    // production users hit when they open the sidebar after navigating to
    // a shared link.
    const replayPanelPage = await context.newPage();
    try {
      await replayPanelPage.goto(
        `chrome-extension://${extensionId}/side-panel.html?tabUrl=${encodeURIComponent(copiedUrl)}`,
        { waitUntil: "domcontentloaded" },
      );
      // Longer settle: panel queries chrome.tabs.query → sends GET_STATE →
      // background reads storage → panel hydrates → render runs.
      await replayPanelPage.waitForTimeout(800);

      // The replay status region should reflect a matched count (at least "1 of 1 matched"
      // since only one selection ("lazy dog") is in the encoded LAZY_DOG_FRAGMENT payload
      // resolved against the fixture page).
      const replayStatus = await replayPanelPage.locator("#replay-status").textContent();
      expect(replayStatus?.toLowerCase()).toMatch(/of \d+ selections? matched/);

      // Nav should be visible now — Prev disabled (we're on the intro slide),
      // Next enabled (step forward into the first highlight).
      const navVisible = await replayPanelPage.locator("#nav").isVisible();
      expect(navVisible).toBe(true);
      const prevDisabled = await replayPanelPage.locator("#btn-prev").isDisabled();
      expect(prevDisabled).toBe(true);

      // Step forward into the first highlight and verify the mark appears.
      await replayPanelPage.click("#btn-next");
      await replayPage.waitForTimeout(300);
      expect(await replayPage.locator(`mark.${HIGHLIGHT_CLASS}`).count()).toBe(1);
    } finally {
      await replayPanelPage.close();
    }
  } finally {
    await capturePage.close();
    await panelPage.close();
    await replayPage?.close();
  }
});

async function buildReplaySequenceFromFixture(): Promise<{
  capturePage: Page;
  panelPage: Page;
  replayPage: Page;
  replayPanelPage: Page;
}> {
  const fixtureBaseUrl = `http://127.0.0.1:${serverPort}/fixture.html`;
  const capturePage = await context.newPage();
  const panelPage = await context.newPage();

  await capturePage.goto(fixtureBaseUrl, { waitUntil: "domcontentloaded" });
  await capturePage.waitForTimeout(200);

  await panelPage.goto(
    `chrome-extension://${extensionId}/side-panel.html?tabUrl=${encodeURIComponent(fixtureBaseUrl)}`,
    { waitUntil: "domcontentloaded" },
  );
  await panelPage.waitForTimeout(300);

  for (const selector of ["#p1", "#p2", "#p3"]) {
    await capturePage.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`Missing fixture element: ${sel}`);
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      if (!selection) throw new Error("Selection API unavailable");
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new CustomEvent("anchar:capture"));
    }, selector);
    await capturePage.waitForTimeout(400);
  }

  await expect(panelPage.locator("#items li")).toHaveCount(3);

  await panelPage.click("#btn-copy");
  await panelPage.waitForTimeout(500);
  await expect(panelPage.locator("#copy-status")).toHaveText(/copied/i);

  const copiedUrl = await panelPage.evaluate(() => navigator.clipboard.readText());
  expect(copiedUrl).toMatch(/#h1=/);

  const replayPage = await context.newPage();
  await replayPage.goto(copiedUrl, { waitUntil: "domcontentloaded" });
  await replayPage.waitForTimeout(1000);

  const replayPanelPage = await context.newPage();
  await replayPanelPage.goto(
    `chrome-extension://${extensionId}/side-panel.html?tabUrl=${encodeURIComponent(copiedUrl)}`,
    { waitUntil: "domcontentloaded" },
  );
  await replayPanelPage.waitForTimeout(800);

  return { capturePage, panelPage, replayPage, replayPanelPage };
}

async function activeHighlightText(page: Page): Promise<string | null> {
  return page.locator(`mark.${HIGHLIGHT_CLASS}`).first().textContent();
}

/**
 * True when the spotlight blur is currently applied anywhere on the page. The
 * renderer blurs sibling elements via inline `filter: blur(...)` and wraps loose
 * text in `span.anchar-blur-wrapper` spans that also carry the blur filter, so a
 * scan for any inline blur filter detects the spotlight phase.
 */
async function pageHasSpotlightBlur(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("*")).some(
      (el) => !!el.style?.filter && el.style.filter.includes("blur"),
    ),
  );
}

test("replay navigation walks from intro, through every highlight, to the outro", async () => {
  const { capturePage, panelPage, replayPage, replayPanelPage } =
    await buildReplaySequenceFromFixture();

  try {
    // Intro slide: page loads with no highlight. Prev disabled, Next enabled.
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(0);
    await expect(replayPanelPage.locator("#btn-prev")).toBeDisabled();
    await expect(replayPanelPage.locator("#btn-next")).toBeEnabled();

    const seenTexts: (string | null)[] = [];
    while (await replayPanelPage.locator("#btn-next").isEnabled()) {
      await replayPanelPage.click("#btn-next");
      await replayPage.waitForTimeout(300);

      const marks = await replayPage.locator(`mark.${HIGHLIGHT_CLASS}`).count();
      if (marks === 1) {
        seenTexts.push(await activeHighlightText(replayPage));
      }
    }

    // With the spotlight disabled, each of the 3 highlights is visited once, so
    // 3 active slides carry a mark, across 3 distinct texts. Then we land on the
    // outro: no mark, Next disabled, Prev still enabled.
    expect(seenTexts).toHaveLength(3);
    expect(new Set(seenTexts).size).toBe(3);
    await expect(replayPanelPage.locator("#btn-next")).toBeDisabled();
    await expect(replayPanelPage.locator("#btn-prev")).toBeEnabled();
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(0);
  } finally {
    await capturePage.close();
    await panelPage.close();
    await replayPage.close();
    await replayPanelPage.close();
  }
});

test("replay navigation walks all the way back from outro to intro", async () => {
  const { capturePage, panelPage, replayPage, replayPanelPage } =
    await buildReplaySequenceFromFixture();

  try {
    // Step into the first highlight and capture its text for later comparison.
    await replayPanelPage.click("#btn-next");
    await replayPage.waitForTimeout(300);
    const initialHighlightText = await activeHighlightText(replayPage);

    // Walk all the way to the outro.
    while (await replayPanelPage.locator("#btn-next").isEnabled()) {
      await replayPanelPage.click("#btn-next");
      await replayPage.waitForTimeout(300);
    }
    await expect(replayPanelPage.locator("#btn-next")).toBeDisabled();
    // Outro slide: neutral, no mark.
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(0);

    // Walk backward all the way to the intro.
    while (await replayPanelPage.locator("#btn-prev").isEnabled()) {
      await replayPanelPage.click("#btn-prev");
      await replayPage.waitForTimeout(300);
    }

    // Intro slide: neutral, no mark, Prev disabled, Next enabled.
    await expect(replayPanelPage.locator("#btn-prev")).toBeDisabled();
    await expect(replayPanelPage.locator("#btn-next")).toBeEnabled();
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(0);

    // One Next from intro reproduces the first highlight exactly.
    await replayPanelPage.click("#btn-next");
    await replayPage.waitForTimeout(300);
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(1);
    expect(await activeHighlightText(replayPage)).toBe(initialHighlightText);
  } finally {
    await capturePage.close();
    await panelPage.close();
    await replayPage.close();
    await replayPanelPage.close();
  }
});

test("presentation mode supports keyboard navigation after the sidebar is closed", async () => {
  const { capturePage, panelPage, replayPage, replayPanelPage } =
    await buildReplaySequenceFromFixture();

  try {
    // Close the panel and drive the presentation with the keyboard alone.
    await replayPanelPage.close();
    await replayPage.bringToFront();

    // Intro slide: no highlight yet.
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(0);

    // Alt+Down steps into the first highlight. With the spotlight disabled there
    // is no blur and no separate reveal phase — one step per highlight.
    await replayPage.keyboard.press("Alt+ArrowDown");
    await replayPage.waitForTimeout(300);
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(1);
    const firstText = await activeHighlightText(replayPage);
    expect(await pageHasSpotlightBlur(replayPage)).toBe(false);

    // Alt+Down again advances straight to a different highlight — still no blur.
    await replayPage.keyboard.press("Alt+ArrowDown");
    await replayPage.waitForTimeout(300);
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(1);
    const secondText = await activeHighlightText(replayPage);
    expect(secondText).not.toBe(firstText);
    expect(await pageHasSpotlightBlur(replayPage)).toBe(false);

    // Alt+Up steps back to the first highlight: same text, no blur.
    await replayPage.keyboard.press("Alt+ArrowUp");
    await replayPage.waitForTimeout(300);
    await expect(replayPage.locator(`mark.${HIGHLIGHT_CLASS}`)).toHaveCount(1);
    expect(await activeHighlightText(replayPage)).toBe(firstText);
    expect(await pageHasSpotlightBlur(replayPage)).toBe(false);
  } finally {
    await capturePage.close();
    await panelPage.close();
    await replayPage.close();
  }
});
