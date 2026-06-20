import { defineConfig } from "vitest/config";

export default defineConfig({
  // The content script reads a build-time flag injected by tsup `define`. Under
  // vitest there is no tsup, so define it here (always false) to avoid a
  // ReferenceError when the module loads and to keep the e2e branch dead.
  define: { __ANCHAR_E2E_HOOKS__: "false" },
  test: {
    environment: "happy-dom",
    include: ["test/**/*.test.ts"],
    exclude: ["test/e2e/**"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.d.ts"],
    },
    globals: false,
  },
});
