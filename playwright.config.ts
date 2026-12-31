import { defineConfig, devices } from "@playwright/test";

// Never reuse a developer's server or spend live quota during browser tests.
const baseURL = "http://127.0.0.1:3197";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000, expect: { timeout: 15_000 },
  retries: 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.PW_CHROME_CHANNEL || undefined,
      },
    },
    {
      name: "edge",
      use: {
        ...devices["Desktop Edge"],
        channel: "msedge",
      },
    },
    {
      name: "mobile-chrome",
      use: {
        ...devices["Pixel 5"],
        channel: process.env.PW_CHROME_CHANNEL || undefined,
      },
    },
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
        launchOptions: process.env.PW_FIREFOX_BIN
          ? { executablePath: process.env.PW_FIREFOX_BIN }
          : undefined,
      },
    },
    {
      name: "webkit",
      use: {
        ...devices["Desktop Safari"],
        launchOptions: process.env.PW_WEBKIT_BIN
          ? { executablePath: process.env.PW_WEBKIT_BIN }
          : undefined,
      },
    },
  ],
  webServer: {
    command: "node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3197",
    url: baseURL,
    env: { GEMINI_API_KEY: "", GEMINI_MODEL: "" },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
