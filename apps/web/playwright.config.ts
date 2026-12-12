import { defineConfig, devices } from "@playwright/test";

/**
 * e2e for the app screens. Point at a running app with E2E_BASE_URL, or let Playwright start
 * `next dev` on port 3200. Live-mode tests read mainnet and the recorder; skip them with E2E_LIVE=0.
 */
const port = Number(process.env.E2E_PORT ?? 3200);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `pnpm exec next dev --webpack --port ${port}`,
        url: `${baseURL}/api/position`,
        timeout: 180_000,
        reuseExistingServer: true,
      },
});
