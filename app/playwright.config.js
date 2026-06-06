import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://localhost:5173', trace: 'on-first-retry' },
  webServer: {
    // Emulators + dev server together so E2E hits a real (local) Firebase.
    command: 'firebase emulators:exec --only firestore,auth,storage "npm run dev"',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});