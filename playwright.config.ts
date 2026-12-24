import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.e2e.ts",
  use: { baseURL: "http://localhost:3000", viewport: { width: 390, height: 844 } },
  webServer: { command: "bun run dev", url: "http://localhost:3000", reuseExistingServer: true },
});