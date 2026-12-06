import { defineConfig } from "@playwright/test"

/**
 * Subtitled full-product demo video (see e2e/demo-video.spec.ts).
 * Expects the same running servers as the regular demo (DB + backend :3000 + frontend :5173).
 *   npx playwright test -c playwright.video.config.ts
 * The recording lands in e2e/video-output/.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "demo-video.spec.ts",
  timeout: 20 * 60_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "e2e/video-output",
  use: {
    baseURL: "http://localhost:5173",
    actionTimeout: 20_000,
    viewport: { width: 1280, height: 720 },
    locale: "uk-UA",
    headless: true,
    video: { mode: "on", size: { width: 1280, height: 720 } },
  },
})
