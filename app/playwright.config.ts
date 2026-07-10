import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const functionsDir = path.resolve(appDir, '../functions');
const firebaseCli = path.resolve(appDir, '../node_modules/firebase-tools/lib/bin/firebase.js');
const firebaseConfigHome = path.join(appDir, '.firebase-config');

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'on-first-retry' },
  webServer: {
    command: `npm --prefix "${functionsDir}" run build && node "${firebaseCli}" emulators:exec --project demo-watershed --only functions,firestore,auth,storage "npm run dev -- --host 127.0.0.1"`,
    cwd: appDir,
    env: {
      ...process.env,
      VITE_USE_FIREBASE_EMULATORS: 'true',
      VITE_FIREBASE_API_KEY: 'demo-api-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'demo-watershed.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-watershed',
      VITE_FIREBASE_STORAGE_BUCKET: 'demo-watershed.appspot.com',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
      VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000000000',
      VITE_FIREBASE_MEASUREMENT_ID: 'G-0000000000',
      VITE_RECAPTCHA_SITE_KEY: 'unused-in-emulator',
      XDG_CONFIG_HOME: firebaseConfigHome,
      APPDATA: firebaseConfigHome,
    },
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
