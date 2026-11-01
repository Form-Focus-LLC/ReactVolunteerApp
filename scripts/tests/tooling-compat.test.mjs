import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);

test('Firebase and archive file selection retain nested files and exclusion rules', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tooling-files-'));
  try {
    for (const name of ['public/index.html', 'public/app.js', 'nested/data.json', '.env.example',
      'nested/private.local', 'firebase-debug.log', '.firebase/state']) {
      const file = path.join(dir, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, 'fixture');
    }
    const firebase = createRequire(require.resolve('firebase-tools/package.json'));
    const { listFiles } = firebase('./lib/listFiles');
    assert.deepEqual(listFiles(dir, ['**/*.local']).sort(),
      ['.env.example', 'nested/data.json', 'public/app.js', 'public/index.html']);
    const archiver = createRequire(firebase.resolve('archiver/package.json'));
    const { file } = archiver('archiver-utils');
    assert.deepEqual(file.expand({ cwd: dir }, ['public/*', '!**/*.js']).sort(), ['public/index.html']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

