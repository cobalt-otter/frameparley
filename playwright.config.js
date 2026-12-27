import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: "tests",
  workers: 1,
  timeout: 45000,
  use: {
    browserName: "chromium",
    headless: true,
    viewport: { width: 1366, height: 900 },
    acceptDownloads: true,
  },
  reporter: "line",
})
