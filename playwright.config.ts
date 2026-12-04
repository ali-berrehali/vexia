import { defineConfig } from '@playwright/test'

/**
 * Which browser the suite runs in. Leave PLAYWRIGHT_CHROMIUM_PATH
 * unset and Playwright uses the Chromium it installed itself
 * (`npx playwright install chromium`, one time). Set the variable
 * to point at a different Chromium or Chrome binary when you need
 * the suite to run against that one instead.
 */
const browserBinary = process.env.PLAYWRIGHT_CHROMIUM_PATH

/**
 * Playwright E2E configuration (Phase 5).
 *
 * Runs against the production build served by `vite preview` on
 * http://localhost:4174 (port 4173 is skipped so the suite never
 * clashes with another app on this machine). Headless Chromium
 * only. The browser lives in Playwright's own cache
 * (~/.cache/ms-playwright) and is never committed.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4174',
    trace: 'on-first-retry',
    ...(browserBinary ? { launchOptions: { executablePath: browserBinary } } : {}),
  },
  webServer: {
    command: 'npm run preview -- --port 4174 --strictPort',
    url: 'http://localhost:4174',
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
})
