import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const firebaseCli = path.resolve(appDir, '../node_modules/firebase-tools/lib/bin/firebase.js');
const firebaseConfigHome = path.join(appDir, '.firebase-config');

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'on-first-retry' },
  webServer: {
    command: `node "${firebaseCli}" emulators:exec --project demo-watershed --only firestore,auth,storage "npm run dev -- --host 127.0.0.1"`,
    cwd: appDir,
    env: {
      ...process.env,
      VITE_USE_FIREBASE_EMULATORS: 'true',
      VITE_FIREBASE_PROJECT_ID: 'demo-watershed',
      VITE_RECAPTCHA_SITE_KEY: 'unused-in-emulator',
      XDG_CONFIG_HOME: firebaseConfigHome,
      APPDATA: firebaseConfigHome,
    },
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
