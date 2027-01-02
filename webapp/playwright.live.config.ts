import { defineConfig, devices } from "@playwright/test";
import "./scripts/e2e_coverage.mjs"; // writes coverage only when E2E_COVERAGE is set (CI)

/**
 * The live people area against a faked server: the app starts with VITE_ADMIN_API pointing at an origin nobody
 * listens on, and e2e/live-people.spec.ts answers every call with page.route. Run with `npm run e2e:live`.
 */
/** PW_LIVE_PORT lets two checkouts run the live suite side by side (default 4174). */
const PORT = Number(process.env.PW_LIVE_PORT ?? 4174);

// The same minified build; with coverage it also writes the source maps next to it (not named in the code).
const maps = process.env.E2E_COVERAGE ? " --sourcemap hidden" : "";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /live-[a-z-]+\.spec\.ts/,
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  // Small find 2026-12-24 01:25 (boss): each test by name, not dots, and a report of the run kept (gitignored).
  reporter: [["list"], ["json", { outputFile: "test-results/live-report.json" }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...devices["Desktop Chrome"],
    ...(process.env.PW_CHROMIUM ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } } : {}),
  },
  webServer: {
    // Always the production build, locally too (as CI). On the dev server the maps (live map, trip route map) start
    // maplibre's module worker from node_modules, served "Cache-Control: no-cache": Chromium fetches that worker
    // script twice and Playwright never sees the second fetch finish, so "networkidle" never comes and
    // live-realdata.spec.ts timed out on /?tab=live, /live, /trips/T2001 and /trips/T2002. The build emits the worker
    // as a hashed asset and both fetches finish. PW_LIVE_DEV=1 keeps the dev server (hot reload) for other work.
    command: process.env.PW_LIVE_DEV && !process.env.CI
      ? `npm run dev -- --host 127.0.0.1 --port ${PORT} --strictPort`
      : `npx vite build --outDir dist-live${maps} && npx vite preview --outDir dist-live --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: { VITE_ADMIN_LANGUAGE: "en", VITE_ADMIN_API: "http://127.0.0.1:4310" },
    timeout: 300_000,
  },
});
