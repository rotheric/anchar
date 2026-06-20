import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "test/e2e",
  testMatch: "**/*.test.ts",
  globalSetup: "./test/e2e/global-setup.ts",
  timeout: 30_000,
  retries: 1,
  use: {
    headless: true,
  },
  reporter: [["list"]],
});
