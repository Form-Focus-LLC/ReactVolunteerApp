import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Installs only local files and a user timer. No cloud IAM or data changes.
process.umask(0o077);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configDir = join(homedir(), '.config/tillery-backup');
const installDir = join(homedir(), '.local/lib/tillery-backup');
const backupDirectory = join(homedir(), 'Backups/TilleryStreet/production');
// Documents kept out of the public repository; included in every encrypted archive.
const privateDocsDirectory = join(dirname(repoRoot), 'private-docs');
const unitDir = join(homedir(), '.config/systemd/user');
for (const dir of [configDir, installDir, backupDirectory, unitDir]) await mkdir(dir, { recursive: true, mode: 0o700 });
const keyFile = join(configDir, 'encryption.key');
try { await writeFile(keyFile, randomBytes(32), { mode: 0o600, flag: 'wx' }); }
catch (e) { if (e.code !== 'EEXIST') throw e; }
assert.equal((await readFile(keyFile)).length, 32, 'Existing encryption key is invalid; do not overwrite it.');
await chmod(keyFile, 0o600);
const config = { project: 'tillerystreettrail', repoRoot, keyFile, backupDirectory, privateDocsDirectory, retainDays: 30 };
const configFile = join(configDir, 'config.json');
try { await writeFile(configFile, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); }
catch (e) {
  if (e.code !== 'EEXIST') throw e;
  assert.deepEqual(JSON.parse(await readFile(configFile, 'utf8')), config, 'Existing configuration differs; review before reinstalling.');
}
await copyFile(join(repoRoot, 'scripts/local-backup.mjs'), join(installDir, 'local-backup.mjs'));
await copyFile(join(repoRoot, 'docs/LOCAL_BACKUPS.md'), join(installDir, 'RECOVERY.md'));
// Quote systemd arguments and escape its percent specifiers.
const quoted = s => '"' + s.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%') + '"';
await writeFile(join(unitDir, 'tillery-backup.service'), `[Unit]
Description=Encrypted production backup for Tillery Street
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
UMask=0077
WorkingDirectory=${repoRoot.replaceAll('%', '%%')}
ExecStart=/usr/bin/flock -n ${quoted(join(configDir, 'backup.lock'))} ${quoted(process.execPath)} ${quoted(join(installDir, 'local-backup.mjs'))} backup
TimeoutStartSec=30min
NoNewPrivileges=true
PrivateTmp=true
`, { mode: 0o600 });
await writeFile(join(unitDir, 'tillery-backup.timer'), `[Unit]
Description=Nightly Tillery production backup at 2 AM Chicago time

[Timer]
OnCalendar=*-*-* 02:00:00 America/Chicago
Persistent=true
RandomizedDelaySec=5min
OnBootSec=10min
OnUnitInactiveSec=1h
Unit=tillery-backup.service

[Install]
WantedBy=timers.target
`, { mode: 0o600 });
for (const args of [['--user', 'daemon-reload'], ['--user', 'enable', '--now', 'tillery-backup.timer']]) {
  const result = spawnSync('/usr/bin/systemctl', args, { stdio: 'inherit' });
  assert.equal(result.status, 0, 'Could not activate the user backup timer.');
}
console.log(`Local backup timer enabled. Archives: ${backupDirectory}. Keep an offline copy of ${keyFile}.`);
