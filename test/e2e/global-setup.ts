import { execSync } from "node:child_process";

/**
 * Playwright global setup.
 *
 * Builds both extension bundles with the E2E capture bridge enabled
 * (`ANCHAR_E2E=1`). The `anchar:capture` CustomEvent listener in the content script is
 * gated behind this flag, so production builds (`npm run build`) never ship it;
 * only this e2e build, which the tests load from `dist/`, includes it.
 */
export default function globalSetup(): void {
  execSync("npm run build", {
    stdio: "inherit",
    env: { ...process.env, ANCHAR_E2E: "1" },
  });
}
