import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(appDir, '..');
const functionsDir = path.join(repoRoot, 'functions');
const firebaseCli = path.join(repoRoot, 'node_modules/firebase-tools/lib/bin/firebase.js');
const firebaseJson = path.join(repoRoot, 'firebase.json');
const firebaseConfigHome = path.join(appDir, '.firebase-config');
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with ${signal || code}`));
    });
  });
}

const emulatorEnvironment = {
  ...process.env,
  FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true',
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
};

try {
  await run(npmCommand, ['--prefix', functionsDir, 'run', 'build'], { cwd: repoRoot, env: process.env });
  // Firebase owns the lifecycle. Its exec child starts Vite and Playwright;
  // when that child exits, Firebase shuts down every emulator before this
  // runner returns. This prevents Playwright from orphaning the Java process.
  await run(process.execPath, [
    firebaseCli,
    'emulators:exec',
    '--config', firebaseJson,
    '--project', 'demo-watershed',
    '--only', 'functions,firestore,auth,storage',
    'node scripts/run-e2e-suite.mjs',
  ], { cwd: appDir, env: emulatorEnvironment });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
