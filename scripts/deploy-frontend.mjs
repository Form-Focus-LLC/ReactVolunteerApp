import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { developmentFirebaseConfig, validateDevelopmentEnvironment } from './development-config.mjs';

export function hostingConfig(base, env) {
  const project = env.FIREBASE_PROJECT_ID;
  assert.ok(['tillerystreettrail', 'tillerystreettrail-dev'].includes(project), 'Unknown Hosting project');
  if (project === 'tillerystreettrail-dev') validateDevelopmentEnvironment(env);
  for (const key of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_APP_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID', 'VITE_RECAPTCHA_SITE_KEY']) {
    assert.ok(env[key], `Missing ${key}`);
  }
  assert.equal(env.VITE_FIREBASE_PROJECT_ID, project, 'Client/backend project mismatch');
  assert.equal(env.VITE_FIREBASE_AUTH_DOMAIN, `${project}.firebaseapp.com`);
  assert.equal(env.VITE_FIREBASE_STORAGE_BUCKET, `${project}.firebasestorage.app`);
  assert.notEqual(env.VITE_USE_FIREBASE_EMULATORS, 'true', 'Cannot publish an emulator build');
  assert.notEqual(env.VITE_LOCAL_EMAIL_AUTO_VERIFY, 'true', 'Cannot publish automatic email verification');
  const config = project.endsWith('-dev') ? developmentFirebaseConfig(base) : structuredClone(base);
  config.hosting.site = project;
  // Remove every backend target, not just exclude it on the command line.
  return {hosting:config.hosting};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const config = hostingConfig(JSON.parse(readFileSync(path.join(root, 'firebase.json'), 'utf8')), process.env);
  console.log(`Frontend-only Hosting target: ${config.hosting.site}. No Functions or rules will deploy.`);
  if (process.argv.includes('--apply')) {
    const temporary = path.join(root, `.firebase.frontend.${process.pid}.json`);
    try {
      writeFileSync(temporary, JSON.stringify(config));
      const result = spawnSync(process.execPath, [path.join(root, 'node_modules/firebase-tools/lib/bin/firebase.js'),
        'deploy', '--only', 'hosting', '--project', config.hosting.site, '--config', temporary, '--non-interactive'],
      {cwd:root, env:process.env, stdio:'inherit'});
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    } finally { rmSync(temporary, {force:true}); }
  } else console.log('Dry run. Add --apply to build and publish the frontend.');
}
