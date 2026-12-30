import { defineConfig } from "@playwright/test";
const baseURL = process.env.BASE_URL || "http://127.0.0.1:3077";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    channel: process.env.CHROME_CHANNEL,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: "npm run start -- --hostname 127.0.0.1 --port 3077",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      },
});
