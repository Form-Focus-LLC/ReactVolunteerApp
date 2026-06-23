import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(path.join(root, 'firebase.config.json'), 'utf8'));
const firebaseJson = JSON.parse(readFileSync(path.join(root, 'firebase.json'), 'utf8'));
const checks = ['auth', 'firestore', 'storage', 'functions', 'hosting'];
let failed = false;
for (const key of checks) {
  const expected = config.emulators[key]?.port;
  const actual = firebaseJson.emulators?.[key]?.port;
  if (expected !== actual) {
    console.error(`[config drift] emulators.${key}.port: firebase.config.json=${expected} firebase.json=${actual}`);
    failed = true;
  }
}
if (failed) {
  console.error('\nfirebase.json and firebase.config.json have drifted. Update firebase.json to match.');
  process.exit(1);
}
console.log('Emulator config is in sync.');