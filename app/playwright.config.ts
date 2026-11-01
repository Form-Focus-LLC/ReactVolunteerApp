import { defineConfig } from '@playwright/test';
const requestedAppPort = Number(process.env.E2E_APP_PORT || 5173);
const appPort = Number.isInteger(requestedAppPort) && requestedAppPort > 0 && requestedAppPort <= 65535
  ? requestedAppPort
  : 5173;
const baseURL = `http://127.0.0.1:${appPort}`;
const isCI = Boolean(process.env.CI);
const isolatedMailing = process.env.E2E_ISOLATED_MAILING === 'true';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  // Cold emulator workers can exceed Playwright's default 5-second assertion
  // budget. These remain upper bounds; successful checks return immediately.
  timeout: isCI ? 60_000 : 30_000,
  expect: { timeout: isCI ? 15_000 : 5_000 },
  grep: isolatedMailing ? /@isolated-mailing/ : undefined,
  grepInvert: isCI && !isolatedMailing ? /@isolated-mailing/ : undefined,
  outputDir: isolatedMailing ? 'test-results-isolated' : 'test-results',
  retries: isolatedMailing ? 0 : isCI ? 1 : 0,
  failOnFlakyTests: isCI,
  reporter: isCI
    ? [['dot'], ['html', { outputFolder: isolatedMailing ? 'playwright-report-isolated' : 'playwright-report', open: 'never' }]]
    : 'list',
  use: {
    baseURL,
    actionTimeout: isCI ? 30_000 : 0,
    navigationTimeout: isCI ? 30_000 : 0,
    trace: 'retain-on-first-failure',
    screenshot: 'on-first-failure',
  },
});
