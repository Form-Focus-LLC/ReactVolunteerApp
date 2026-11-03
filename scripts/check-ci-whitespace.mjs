import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const head = process.env.GITHUB_SHA;
const base = event.pull_request?.base?.sha || event.before;
if (!/^[a-f0-9]{40}$/.test(head || '')) throw new Error('Missing CI commit');
const git = args => execFileSync('git', args, { stdio: 'inherit' });
if (/^[a-f0-9]{40}$/.test(base || '') && !/^0+$/.test(base)) {
  git(['diff', '--check', base, head]);
} else git(['diff-tree', '--check', '--root', head]);
