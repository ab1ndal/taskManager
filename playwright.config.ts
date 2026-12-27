import { defineConfig, devices } from "@playwright/test";
import { AUTH_FILE, E2E_RUN } from "./e2e/fixtures";

/**
 * End-to-end harness for the real, authenticated app.
 *
 * Everything before Phase 6.5 was verified either in jsdom (no layout, no real browser) or against
 * a fixture preview route (no auth, no database). Neither exercises the pages a signed-in user
 * actually sees, which is where the last round of visual defects lived. These specs sign in through
 * the real login form against a seeded throwaway workspace and drive the app.
 *
 * `globalSetup` seeds that data with the service-role key and `globalTeardown` removes it, so a run
 * leaves the project exactly as it found it.
 */

const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "./e2e",
  outputDir: `test-results/${E2E_RUN || "default"}`,
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], storageState: AUTH_FILE },
    },
    {
      name: "webkit",
      dependencies: ["setup"],
      use: { ...devices["Desktop Safari"], storageState: AUTH_FILE },
    },
    {
      name: "firefox",
      dependencies: ["setup"],
      use: { ...devices["Desktop Firefox"], storageState: AUTH_FILE },
    },
    {
      // Mobile Safari on a notched device: the deliverable ships as an iPhone app, so the phone
      // layout is a first-class target rather than a narrow-viewport afterthought. 393px is the
      // narrower of the two phones this ships to, and the width at which the nav used to wrap.
      name: "iphone",
      dependencies: ["setup"],
      use: { ...devices["iPhone 14 Pro"], storageState: AUTH_FILE },
    },
    {
      // The other phone it ships to, at 402px. Pixel baselines stay on the 393px project alone:
      // at nine pixels apart the two sets would differ only in width and double the cost of every
      // intentional visual change. This project is here for geometry — overflow, touch targets,
      // overlap — which is what actually differs between the two.
      name: "iphone-16-pro",
      dependencies: ["setup"],
      testIgnore: /screenshots\.spec\.ts/,
      use: { ...devices["iPhone 16 Pro"], storageState: AUTH_FILE },
    },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/login`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
