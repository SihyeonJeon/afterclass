import { defineConfig } from "@playwright/test";

/** The single end-to-end check. Run by `npm run test:e2e` only; vitest never picks it up. */
export default defineConfig({
  testDir: ".",
  testMatch: "recover.spec.ts",
  timeout: 90_000,
  retries: 0,
  reporter: [["list"]],
  use: { browserName: "chromium", headless: true },
});
