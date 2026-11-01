import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Explicit bucket selection avoids restricted default-bucket discovery without
// granting the deployer additional data access or changing any policy contents.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = 'tillerystreettrail';
assert.equal(process.env.FIREBASE_PROJECT_ID, project, 'Production policy deploy requires its explicit project');
const config = JSON.parse(readFileSync(path.join(root, 'firebase.json'), 'utf8'));
assert.equal(typeof config.storage?.rules, 'string');
config.storage = [{ bucket: `${project}.firebasestorage.app`, rules: config.storage.rules }];
console.log(`Policy target: ${project}; Storage bucket: ${config.storage[0].bucket}`);
if (process.argv.includes('--apply')) {
  const temporary = path.join(root, `.firebase.production-policy.${process.pid}.json`);
  try {
    writeFileSync(temporary, JSON.stringify(config, null, 2));
    const result = spawnSync(process.execPath, [path.join(root, 'node_modules/firebase-tools/lib/bin/firebase.js'),
      'deploy', '--only', 'firestore:rules,firestore:indexes,storage', '--project', project,
      '--config', temporary, '--non-interactive'], { cwd: root, env: process.env, stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally { rmSync(temporary, { force: true }); }
} else console.log('Dry run: add --apply to deploy the existing rules/index manifests.');
