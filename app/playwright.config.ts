import { defineConfig } from '@playwright/test';
const requestedAppPort = Number(process.env.E2E_APP_PORT || 5173);
const appPort = Number.isInteger(requestedAppPort) && requestedAppPort > 0 && requestedAppPort <= 65535
  ? requestedAppPort
  : 5173;
const baseURL = `http://127.0.0.1:${appPort}`;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  retries: isCI ? 1 : 0,
  failOnFlakyTests: isCI,
  reporter: isCI
    ? [['dot'], ['html', { outputFolder: 'playwright-report', open: 'never' }]]
    : 'list',
  use: {
    baseURL,
    trace: 'retain-on-first-failure',
    screenshot: 'on-first-failure',
  },
});
