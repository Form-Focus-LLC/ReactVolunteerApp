import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isDeploymentInput, isNonCodePath } from './ci-change-policy.mjs';

const require = createRequire(new URL('../.github/ci-tools/package.json', import.meta.url));
const ts = require('typescript');
const shaPattern = /^[a-f0-9]{40}$/;
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });

// Ignore positions and printer preferences, but retain syntax, flags, literal
// contents, comments and JSX text. A whitespace-insensitive textual diff would
// miss changes inside strings/templates and JavaScript's automatic semicolons.
export function sourceSignature(file, text) {
  const kind = /\.[cm]?tsx?$/.test(file) ? ts.ScriptKind.TS : /\.jsx$/.test(file) ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : kind);
  if (source.parseDiagnostics.length) return null;
  // Such comments can affect checking, bundling or compilation through their
  // physical placement. Treat edits in these files conservatively.
  if (/@ts-|@jsx|@flow|webpack|vite-ignore|#__PURE__|sourceMappingURL|<reference\b/.test(text)) return null;
  const excluded = new Set(['pos', 'end', 'id', 'text', 'fileName', 'path', 'resolvedPath',
    'originalFileName', 'modifierFlagsCache', 'multiLine', 'singleQuote', 'nodeCount', 'identifierCount', 'symbolCount']);
  const comments = new Map();
  let ordinal = 0;
  function visit(node) {
    const index = ordinal++;
    for (const [side, ranges] of [
      ['leading', ts.getLeadingCommentRanges(text, node.pos)],
      ['trailing', ts.getTrailingCommentRanges(text, node.end)],
    ]) for (const range of ranges || []) {
      const key = `${range.pos}:${range.end}`;
      if (!comments.has(key)) comments.set(key, [index, side, text.slice(range.pos, range.end)]);
    }
    const scalars = Object.entries(node).filter(([key, value]) => !excluded.has(key)
      && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')).sort(([a], [b]) => a.localeCompare(b));
    const children = [];
    ts.forEachChild(node, child => { children.push(visit(child)); });
    let literal = '';
    if (ts.isStringLiteral(node)) {
      // Ignore the choice of quote delimiter, preserving raw escapes (including
      // escaped directives such as "use\\x20strict") as well as decoded text.
      literal = [node.text, node.getText(source).slice(1, -1)];
    } else if ('text' in node && node !== source) literal = [node.text, node.getText(source)];
    return [node.kind, scalars, literal, children];
  }
  const tree = visit(source);
  return JSON.stringify([text.startsWith('\uFEFF'), text.match(/^#![^\r\n]*/)?.[0] || '', tree, [...comments.values()]]);
}

export function sameSource(file, before, after) {
  if (before === after) return true;
  if (file.endsWith('.json')) {
    try { JSON.parse(before); JSON.parse(after); } catch { return false; }
    const tokens = text => {
      const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
      const result = [];
      for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) result.push([kind, scanner.getTokenText()]);
      return JSON.stringify(result);
    };
    return tokens(before) === tokens(after);
  }
  if (!/\.[cm]?[jt]sx?$/.test(file)) return false;
  const previous = sourceSignature(file, before);
  return previous !== null && previous === sourceSignature(file, after);
}

export function changesBetween(base, head, cwd = process.cwd()) {
  if (!shaPattern.test(base) || !shaPattern.test(head)) throw new Error('Expected full commit SHAs');
  git(['merge-base', '--is-ancestor', base, head], cwd);
  const fields = git(['diff', '--raw', '--no-renames', '--abbrev=40', '-z', base, head], cwd).split('\0').filter(Boolean);
  const meaningful = [], formatting = [], notes = [];
  for (let i = 0; i < fields.length; i += 2) {
    const metadata = fields[i].match(/^:(\d+) (\d+) ([a-f0-9]+) ([a-f0-9]+) ([A-Z])$/);
    if (!metadata || !fields[i + 1]) throw new Error('Malformed Git diff');
    const file = fields[i + 1];
    if (isNonCodePath(file)) { notes.push(file); continue; }
    const [, oldMode, newMode, oldBlob, newBlob, status] = metadata;
    if (status === 'M' && oldMode === newMode && ['100644', '100755'].includes(oldMode)
      && sameSource(file, git(['cat-file', 'blob', oldBlob], cwd), git(['cat-file', 'blob', newBlob], cwd))) formatting.push(file);
    else meaningful.push(file);
  }
  return { meaningful, formatting, notes, deploy: meaningful.some(isDeploymentInput) };
}

export function fullyTestedRun(run, payload) {
  if (!shaPattern.test(run.head_sha) || run.status !== 'completed' || run.conclusion !== 'success'
    || !Number.isInteger(run.run_attempt) || run.run_attempt < 1
    || !Array.isArray(payload.jobs) || payload.total_count !== payload.jobs.length) return false;
  const succeeded = name => {
    const matches = payload.jobs.filter(job => job.name === name);
    if (!matches.length || matches.some(job => job.head_sha !== run.head_sha
      || !Number.isInteger(job.run_attempt) || job.run_attempt < 1 || job.run_attempt > run.run_attempt)) return false;
    // A partial rerun retains earlier successful jobs for the same commit.
    // Always use the newest execution of each job, including skipped/failed ones.
    const attempt = Math.max(...matches.map(job => job.run_attempt));
    const latest = matches.filter(job => job.run_attempt === attempt);
    return latest.length === 1 && latest[0].status === 'completed' && latest[0].conclusion === 'success';
  };
  return ['Promotion policy', 'Build and checks', 'Quality gate', ...[
    'accessibility', 'callable-functions-1', 'callable-functions-2', 'callable-functions-3',
    'callable-functions-4', 'callable-functions-5', 'email-scheduling', 'forum-admin-delete',
    'forum-live-thread', 'notification-delivery', 'public-resources', 'volunteer-journey',
  ].map(name => `Browser / ${name}`)].every(succeeded);
}

export async function detectChanges(env = process.env, cwd = process.cwd(), fetcher = fetch) {
  const full = reason => ({ run_full: true, deploy: true, reason });
  if (!shaPattern.test(env.GITHUB_SHA || '') || !/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY || '') || !env.GH_TOKEN) return full('No trusted history context');
  if (Number(env.GITHUB_RUN_ATTEMPT || 1) > 1) return full('Explicit rerun requests all checks');
  try {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    const branch = env.GITHUB_EVENT_NAME === 'pull_request' ? event.pull_request?.base?.ref : env.GITHUB_REF_NAME;
    if (!branch) return full('No target branch');
    const api = async (suffix, params) => {
      const url = new URL(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/${suffix}`);
      url.search = new URLSearchParams(params).toString();
      const response = await fetcher(url, { headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`CI history lookup returned ${response.status}`);
      return response.json();
    };
    let pushDelta;
    if (env.GITHUB_EVENT_NAME === 'push' && shaPattern.test(event.before || '')) {
      pushDelta = changesBetween(event.before, env.GITHUB_SHA, cwd);
    }
    // A promotion PR is the expensive validation boundary. After it merges,
    // the branch push may have a new merge SHA even though its source tree was
    // already tested. Include successful PR runs as reusable ancestors so the
    // push can skip the build/browser matrix while retaining its deploy delta.
    const pullRequests = await api('workflows/ci.yml/runs', { event: 'pull_request', status: 'success', per_page: '30' });
    const pushes = await api('workflows/ci.yml/runs', { branch, event: 'push', status: 'success', per_page: '30' });
    let delta;
    for (const run of [...(pullRequests.workflow_runs || []), ...(pushes.workflow_runs || [])]) {
      if (String(run.id) === env.GITHUB_RUN_ID) continue;
      const jobs = await api(`runs/${run.id}/jobs`, { filter: 'all', per_page: '100' });
      if (!fullyTestedRun(run, jobs)) continue;
      try { delta = changesBetween(run.head_sha, env.GITHUB_SHA, cwd); break; } catch { /* Non-ancestor/force-pushed history is not a baseline. */ }
    }
    if (!delta) return full('No successful fully tested ancestor');
    const detail = `${delta.meaningful.length} meaningful, ${delta.formatting.length} formatting, ${delta.notes.length} documentation paths`;
    const deploy = pushDelta ? pushDelta.deploy : delta.deploy;
    if (!delta.meaningful.length) return { run_full: false, deploy,
      reason: `Equivalent to tested ancestor: ${detail}; deployment delta: ${deploy}` };
    // Reuse the same exact commit's complete tests when synchronizing main/dev.
    const exact = await api('workflows/ci.yml/runs', { head_sha: env.GITHUB_SHA, status: 'success', per_page: '10' });
    for (const run of exact.workflow_runs || []) {
      if (String(run.id) === env.GITHUB_RUN_ID || run.head_sha !== env.GITHUB_SHA) continue;
      if (fullyTestedRun(run, await api(`runs/${run.id}/jobs`, { filter: 'all', per_page: '100' }))) {
        return { run_full: false, deploy, reason: `Exact commit already fully tested in run ${run.id}; ${detail}` };
      }
    }
    return { run_full: true, deploy, reason: detail };
  } catch (error) { return full(`Cannot prove equivalence: ${error.message}`); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await detectChanges();
  console.log(result.reason);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run_full=${result.run_full}\ndeploy=${result.deploy}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Change detection\n${result.reason}\nFull tests: ${result.run_full}; deployment: ${result.deploy}.\n`);
}
