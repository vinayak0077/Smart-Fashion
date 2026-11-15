// @path: playwright.config.js
/**
 * Playwright settings (Phase 9, item 014a, added). Runs only tests/e2e/*.spec.js, in Chrome, one at a time.
 * - Default address is the dev server (http://localhost:5173). `npm run test:e2e` starts `npm run dev` itself.
 * - To test a live site instead, set E2E_BASE_URL (for example your Netlify address). Then no dev server is started.
 * - The tests place real test orders in YOUR development project, so they only run when E2E_ALLOW_ORDERS=yes.
 * First time only: `npx playwright install chromium`.
 */
import process from 'node:process';
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL || 'http://localhost:5173';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.js',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: 'npm run dev', url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});

// END OF FILE
