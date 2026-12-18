// End-to-end suite: a real Chromium against `vp dev` in mock mode.
//
// The Vitest browser project (`tests/browser`) mounts components and cannot
// exercise SvelteKit form actions; these tests own the round trip that matters
// for logging a run: POST the action, redirect to the new run, render it from
// the fixtures. They refuse to run unless `.dev.vars` selects mock mode, so a
// stray invocation can never write to the local D1 database.
import { defineConfig, devices } from "@playwright/test";

const PORT = 5199;

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // The mock database is one process-wide in-memory store; parallel saves would
  // race on it and on the single dev server.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // `pnpm exec vp dev`; the flags pin the port the tests use.
    command: `pnpm exec vp dev --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
