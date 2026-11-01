import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadBuild, saveBuild, portNames } from '../../app/scripts/e2e-build.mjs';

test('prepared builds reject changed source, compiled output, project, runtime, and invalid ports', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'e2e-build-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root });
    git('init', '-q');
    await writeFile(path.join(root, 'source.ts'), 'original');
    git('add', 'source.ts');
    for (const name of ['app/dist/index.html', 'functions/lib/index.js', 'functions/src/generatedConfig.ts']) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), 'compiled');
    }
    const ports = Object.fromEntries(portNames.map((name, i) => [name, 20000 + i]));
    await saveBuild(root, ports);
    const original = await readFile(path.join(root, 'e2e-build.json'), 'utf8');
    assert.deepEqual(await loadBuild(root), ports);
    await writeFile(path.join(root, 'source.ts'), 'changed');
    await assert.rejects(() => loadBuild(root), /does not match/);
    await writeFile(path.join(root, 'source.ts'), 'original');
    await writeFile(path.join(root, 'app/dist/index.html'), 'tampered');
    await assert.rejects(() => loadBuild(root), /does not match/);
    await writeFile(path.join(root, 'app/dist/index.html'), 'compiled');
    for (const change of [
      { project: 'production' }, { node: 20 }, { version: 2 },
      { ports: { ...ports, app: ports.auth } },
      { ports: { ...ports, app: -1 } },
      { ports: { ...ports, extra: 30000 } },
    ]) {
      await writeFile(path.join(root, 'e2e-build.json'), JSON.stringify({ ...JSON.parse(original), ...change }));
      await assert.rejects(() => loadBuild(root), /Prepared E2E build|Invalid prepared/);
    }
    await writeFile(path.join(root, 'e2e-build.json'), original);
    // Runtime config and logs created after the build do not alter source identity.
    await writeFile(path.join(root, '.firebase.e2e.123.json'), '{}');
    assert.deepEqual(await loadBuild(root), ports);
  } finally { await rm(root, { recursive: true, force: true }); }
});
