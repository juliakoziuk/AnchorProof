import { defineConfig } from "@playwright/test"

/**
 * Narrated demo (see e2e/demo-voice/README.md). Same servers as the other demos:
 * DB + backend :3000 + frontend :5173.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: /demo-voice.*\.spec\.ts$/,
  timeout: 25 * 60_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "e2e/demo-voice/out/pw",
  use: { baseURL: "http://localhost:5173", actionTimeout: 20_000, headless: true },
})
