import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, lstat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const portNames = ['app', 'auth', 'firestore', 'firestoreWebsocket', 'storage', 'functions', 'hub', 'logging'];
const outputs = ['app/dist', 'functions/lib', 'functions/src/generatedConfig.ts'];

async function digest(root, names) {
  const hash = createHash('sha256');
  async function visit(name) {
    const full = path.join(root, name);
    const stat = await lstat(full);
    if (stat.isSymbolicLink()) throw new Error(`Unexpected build symlink: ${name}`);
    if (stat.isDirectory()) {
      for (const child of (await readdir(full)).sort()) await visit(`${name}/${child}`);
    } else {
      hash.update(`${name}\0`);
      hash.update(await readFile(full));
      hash.update('\0');
    }
  }
  for (const name of names) await visit(name);
  return hash.digest('hex');
}

async function sourceDigest(root) {
  const files = execFileSync('git', ['ls-files', '-z', '--cached'], { cwd: root })
    .toString().split('\0').filter(Boolean).sort();
  return digest(root, files);
}

export async function saveBuild(root, ports) {
  const manifest = {
    version: 1,
    project: 'demo-watershed',
    node: Number(process.versions.node.split('.')[0]),
    source: await sourceDigest(root),
    output: await digest(root, outputs),
    ports,
  };
  await writeFile(path.join(root, 'e2e-build.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

export async function loadBuild(root) {
  const manifest = JSON.parse(await readFile(path.join(root, 'e2e-build.json'), 'utf8'));
  if (manifest.version !== 1 || manifest.project !== 'demo-watershed' || manifest.node !== 22
    || Number(process.versions.node.split('.')[0]) !== 22) {
    throw new Error('Prepared E2E build must use the demo project and Node 22.');
  }
  const ports = manifest.ports;
  if (!ports || Object.keys(ports).length !== portNames.length
    || portNames.some(name => !Number.isInteger(ports[name]) || ports[name] < 1024 || ports[name] > 65535)
    || new Set(Object.values(ports)).size !== portNames.length) {
    throw new Error('Invalid prepared E2E ports.');
  }
  if (manifest.source !== await sourceDigest(root) || manifest.output !== await digest(root, outputs)) {
    throw new Error('Prepared E2E build does not match this source and its compiled outputs. Rebuild it.');
  }
  return ports;
}
