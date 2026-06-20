import { defineConfig } from "tsup";

export default defineConfig([
  // Content script: IIFE format (Firefox MV3 content scripts cannot be ES modules)
  {
    entry: { "content-script": "src/content-script/index.ts" },
    outDir: "dist/firefox",
    format: ["iife"],
    globalName: "__anchar_content__",
    target: "es2022",
    bundle: true,
    splitting: false,
    sourcemap: true,
    clean: false,
    outExtension: () => ({ js: ".js" }),
    define: {
      BROWSER_TARGET: JSON.stringify("firefox"),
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
  // Side panel and background: ESM
  {
    entry: {
      "side-panel": "src/side-panel/ui.ts",
      background: "src/background/firefox.ts",
    },
    outDir: "dist/firefox",
    format: ["esm"],
    target: "es2022",
    bundle: true,
    splitting: false,
    sourcemap: true,
    clean: false,
    define: { BROWSER_TARGET: JSON.stringify("firefox") },
    async onSuccess() {
      const { copyFileSync } = await import("fs");
      const { join } = await import("path");
      copyFileSync(
        join("packaging", "firefox", "manifest.json"),
        join("dist", "firefox", "manifest.json"),
      );
      copyFileSync(
        join("src", "side-panel", "side-panel.html"),
        join("dist", "firefox", "side-panel.html"),
      );
    },
  },
]);
