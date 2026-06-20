/**
 * Firefox JS engine smoke test for the built side-panel bundle.
 *
 * Uses Playwright Firefox as a plain browser (NOT as an extension host — that
 * requires unpacked extension loading which Playwright Firefox does not support
 * for MV3). Loads the built dist/firefox/side-panel.html via a static file
 * server and verifies:
 *  - The page renders without JS errors
 *  - All expected buttons are present with aria-label attributes
 *  - The Firefox JS engine parses and runs our ESM bundle without syntax errors
 *
 * This is NOT a substitute for the full manual smoke test (npm run verify:firefox)
 * but it catches Firefox-specific JS/HTML rendering regressions cheaply in CI.
 *
 * The test runs in headed=false (normal browser mode, no extension).
 * chrome.* / browser.* APIs are absent — every top-level chrome access in the
 * bundle is guarded by `typeof chrome !== "undefined"` (Codex F8), so the page
 * must load with ZERO pageerror events. We no longer silently filter out
 * "chrome is not defined" errors: if any appear, this test fails.
 */

import { test, expect, firefox } from "playwright/test";
import { resolve } from "path";
import { existsSync, readFileSync } from "fs";
import * as http from "http";
import * as net from "net";

const SIDE_PANEL_DIR = resolve("dist/firefox");
const SIDE_PANEL_HTML = resolve("dist/firefox/side-panel.html");

let server: http.Server;
let serverPort: number;

function startServer(): Promise<number> {
  return new Promise((resolve, reject) => {
    const files: Record<string, { content: Buffer | string; type: string }> = {};
    for (const name of ["side-panel.html", "side-panel.js", "side-panel.js.map"]) {
      const p = `${SIDE_PANEL_DIR}/${name}`;
      if (existsSync(p)) {
        files[`/${name}`] = {
          content: readFileSync(p),
          type: name.endsWith(".js")
            ? "application/javascript"
            : name.endsWith(".map")
              ? "application/json"
              : "text/html",
        };
      }
    }
    server = http.createServer((req, res) => {
      const entry = files[req.url ?? "/"] ?? files["/side-panel.html"];
      if (!entry) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": entry.type });
      res.end(entry.content);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as net.AddressInfo;
      resolve(addr.port);
    });
    server.on("error", reject);
  });
}

test.beforeAll(async () => {
  if (!existsSync(SIDE_PANEL_HTML)) {
    throw new Error(
      `Firefox bundle not built. Run 'npm run build:firefox' first. Missing: ${SIDE_PANEL_HTML}`,
    );
  }
  serverPort = await startServer();
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("Firefox: side-panel bundle parses and renders without JS errors", async () => {
  const browser = await firefox.launch({ headless: true });
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  try {
    await page.goto(`http://127.0.0.1:${serverPort}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(500);

    // ZERO JS errors — if the bundle tries to touch chrome.* without a guard,
    // that now fails the test. Previously we filtered those out, which masked
    // the exact class of bug the test was supposed to catch (Codex F8).
    expect(errors).toEqual([]);

    // Page structure present
    expect(await page.locator("#btn-capture").count()).toBe(1);
    expect(await page.locator("#btn-copy").count()).toBe(1);
    expect(await page.locator("#btn-prev").count()).toBe(1);
    expect(await page.locator("#btn-next").count()).toBe(1);
  } finally {
    await browser.close();
  }
});

test("Firefox: all side-panel buttons have accessible names", async () => {
  const browser = await firefox.launch({ headless: true });
  const page = await browser.newPage();

  try {
    await page.goto(`http://127.0.0.1:${serverPort}/side-panel.html`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(300);

    const buttons = await page.locator("button").all();
    expect(buttons.length).toBeGreaterThan(0);
    for (const btn of buttons) {
      const ariaLabel = await btn.getAttribute("aria-label");
      const textContent = (await btn.textContent())?.trim();
      const hasAccessibleName =
        (ariaLabel && ariaLabel.length > 0) || (textContent && textContent.length > 0);
      expect(hasAccessibleName).toBe(true);
    }
  } finally {
    await browser.close();
  }
});

test("Firefox: side-panel ESM bundle imports resolve (no module-not-found errors)", async () => {
  const browser = await firefox.launch({ headless: true });
  const page = await browser.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  try {
    await page.goto(`http://127.0.0.1:${serverPort}/side-panel.html`, { waitUntil: "networkidle" });
    await page.waitForTimeout(300);

    // No module-resolution or syntax errors AND no chrome-is-not-defined
    // console errors — every chrome.* access is guarded in the bundle, so the
    // console must be clean when loaded outside an extension context.
    expect(consoleErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
