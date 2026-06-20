import { defineConfig } from "tsup";

export default defineConfig([
  // Content script: IIFE format (Chrome MV3 content scripts cannot be ES modules)
  {
    entry: { "content-script": "src/content-script/index.ts" },
    outDir: "dist/chrome",
    format: ["iife"],
    globalName: "__anchar_content__",
    target: "es2022",
    bundle: true,
    splitting: false,
    sourcemap: true,
    clean: false,
    outExtension: () => ({ js: ".js" }),
    define: {
      BROWSER_TARGET: JSON.stringify("chrome"),
      // E2E-only capture bridge. Off in production; the e2e global-setup builds
      // with ANCHAR_E2E=1 so Playwright can trigger capture from page context.
      __ANCHAR_E2E_HOOKS__: JSON.stringify(process.env.ANCHAR_E2E === "1"),
    },
    // minifySyntax performs dead-code elimination so the `if (__ANCHAR_E2E_HOOKS__)`
    // branch (and its anchar:capture listener) is physically removed from production
    // bundles, not just left inert.
    esbuildOptions(options) {
      options.minifySyntax = true;
    },
  },
  // Side panel and background: ESM (loaded via <script type="module"> and service_worker type:module)
  {
    entry: {
      "side-panel": "src/side-panel/ui.ts",
      background: "src/background/chrome.ts",
    },
    outDir: "dist/chrome",
    format: ["esm"],
    target: "es2022",
    bundle: true,
    splitting: false,
    sourcemap: true,
    clean: false,
    define: { BROWSER_TARGET: JSON.stringify("chrome") },
    async onSuccess() {
      const { copyFileSync } = await import("fs");
      const { join } = await import("path");
      copyFileSync(
        join("packaging", "chrome", "manifest.json"),
        join("dist", "chrome", "manifest.json"),
      );
      copyFileSync(
        join("src", "side-panel", "side-panel.html"),
        join("dist", "chrome", "side-panel.html"),
      );
    },
  },
]);
