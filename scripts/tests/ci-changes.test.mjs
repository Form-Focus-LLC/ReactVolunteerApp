import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { parse } from 'yaml';
import { sameSource, changesBetween, fullyTestedRun, detectChanges } from '../ci-changes.mjs';
import { nonCodePatterns, isNonCodePath, isDeploymentInput } from '../ci-change-policy.mjs';
import { isFrontendOnly } from '../frontend-release-scope.mjs';

const workflow = parse(readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'));
const suites = workflow.jobs.browser.strategy.matrix.include.map(entry => entry.suite);
const run = (id, sha) => ({ id, head_sha: sha, status: 'completed', conclusion: 'success', run_attempt: 1 });
const jobs = r => {
  const names = ['Promotion policy', 'Build and checks', 'Quality gate', ...suites.map(s => `Browser / ${s}`)];
  return { total_count: names.length, jobs: names.map(name => ({ name, head_sha: r.head_sha,
    run_attempt: r.run_attempt, status: 'completed', conclusion: 'success' })) };
};
function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'ci-changes-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  const write = (file, content) => { mkdirSync(dirname(join(cwd, file)), { recursive: true }); writeFileSync(join(cwd, file), content); };
  const commit = () => { git('add', '.'); git('commit', '-qm', 'fixture'); return git('rev-parse', 'HEAD'); };
  return { cwd, git, write, commit };
}

test('push and PR triggers always report the required gate while change policy skips documentation', () => {
  assert.equal(workflow.concurrency, undefined);
  for (const event of ['push', 'pull_request']) {
    assert.deepEqual(workflow.on[event].branches, ['dev', 'staging', 'main']);
    assert.equal(workflow.on[event]['paths-ignore'], undefined);
  }
  for (const file of ['README.md', 'TODO.md', 'LICENSE', 'LICENSE.txt', 'docs/release.md', 'docs/security/audit.json', 'doc/notes.txt',
    'scripts/TODO.txt', '.agents/skills/test/SKILL.md', '.vscode/settings.json', '.editorconfig', '.github/ISSUE_TEMPLATE/bug.yml']) {
    assert.equal(isNonCodePath(file), true, file);
  }
  for (const file of ['app/public/newsletter.md', 'app/src/content.md', 'app/src/app.tsx', 'app/public/robots.txt',
    '.github/workflows/ci.yml', 'package-lock.json', 'firebase.json', 'functions/src/index.ts', 'Xeditorconfig']) {
    assert.equal(isNonCodePath(file), false, file);
  }
  assert.equal(isFrontendOnly(['docs/release.md', 'app/src/App.tsx']), true);
  assert.equal(isFrontendOnly(['TODO.md', 'functions/src/index.ts']), false);
});

test('source formatting skips preserve literals, JSX text, flags, comments and automatic semicolons', () => {
  const equivalent = [
    ['x.ts', "const a='test';", 'const a = "test";\n'],
    ['x.ts', 'function a(){return 1}', 'function a() {\n  return 1;\n}\n'],
    ['x.ts', 'const x={a:1,b:[2,3]};', 'const x = {\n a: 1,\n b: [2, 3,],\n};'],
    ['x.tsx', 'const x=<img src="a"/>;', 'const x = <img\n src="a"\n />;'],
    ['x.js', '// comment\nconst a=1;', '// comment\nconst a = 1;'],
    ['x.json', '{"a":[1,2]}', '{\n "a": [1, 2]\n}\n'],
  ];
  for (const [file, before, after] of equivalent) assert.equal(sameSource(file, before, after), true, before);
  const meaningful = [
    ['x.ts', 'const x=1', 'let x=1'],
    ['x.ts', 'const x=a+b', 'const x=a-b'],
    ['x.ts', 'const x="a b"', 'const x="ab"'],
    ['x.ts', 'const x=`a b`', 'const x=`ab`'],
    ['x.ts', 'const x=/a b/', 'const x=/ab/'],
    ['x.ts', 'function x(){return\n1}', 'function x(){return 1}'],
    ['x.ts', 'import { X } from "a"', 'import type { X } from "a"'],
    ['x.ts', '"use strict"; f()', '"use\\x20strict"; f()'],
    ['x.ts', '// comment\nconst a=1', '// different\nconst a=1'],
    ['x.ts', '// @ts-ignore\nconst a=1', '// @ts-ignore\nconst a = 1'],
    ['x.ts', 'const a=1', 'const = 1'],
    ['x.tsx', 'const x=<p>a b</p>', 'const x=<p>ab</p>'],
    ['x.json', '{"a":"a b"}', '{"a":"ab"}'],
    ['x.json', '{"a":1,"b":2}', '{"b":2,"a":1}'],
    ['x.json', '{"a":1}', '{"a":2}'],
    ['x.css', 'a{color:red}', 'a { color: red; }'],
  ];
  for (const [file, before, after] of meaningful) assert.equal(sameSource(file, before, after), false, before);
});

test('Git comparison skips notes/formatting but retains additions, deletions, modes and backend edits', t => {
  const repo = repository(t);
  repo.write('app/src/a.ts', 'const x=1;');
  repo.write('remove.ts', 'const a=1;');
  const base = repo.commit();
  repo.write('TODO.md', 'Update notes'); repo.write('app/src/a.ts', 'const x = 1;\n');
  let head = repo.commit();
  assert.deepEqual(changesBetween(base, head, repo.cwd), { meaningful: [], formatting: ['app/src/a.ts'], notes: ['TODO.md'], deploy: false });
  repo.git('mv', 'remove.ts', 'moved.ts');
  chmodSync(join(repo.cwd, 'app/src/a.ts'), 0o755);
  repo.write('functions/src/index.ts', 'export const x=1;'); head = repo.commit();
  const delta = changesBetween(base, head, repo.cwd);
  assert.deepEqual(delta.meaningful, ['app/src/a.ts', 'functions/src/index.ts', 'moved.ts', 'remove.ts']);
  assert.equal(delta.deploy, true);
  assert.throws(() => changesBetween(head, base, repo.cwd));
  assert.throws(() => changesBetween('--bad', head, repo.cwd));
});

test('only successful complete required suites establish a tested baseline', () => {
  const r = run(1, 'a'.repeat(40));
  assert.equal(fullyTestedRun(r, jobs(r)), true);
  for (const mutate of [
    p => { p.jobs[0].conclusion = 'skipped'; },
    p => { p.jobs[2].conclusion = 'failure'; },
    p => { p.jobs[2].head_sha = 'b'.repeat(40); },
    p => { p.jobs[2].run_attempt = 2; },
    p => { p.jobs.pop(); },
    p => { p.jobs.push(p.jobs[0]); p.total_count++; },
  ]) { const payload = jobs(r); mutate(payload); assert.equal(fullyTestedRun(r, payload), false); }
});

test('partial reruns reuse earlier successful jobs but never hide a newer failed or skipped execution', () => {
  const original = run(1, 'a'.repeat(40));
  const retried = { ...original, run_attempt: 2 };
  const payload = jobs(original);
  payload.jobs[2].conclusion = 'failure';
  payload.jobs.push({ ...payload.jobs[2], run_attempt: 2, conclusion: 'success' });
  payload.total_count++;
  assert.equal(fullyTestedRun(retried, payload), true);
  for (const conclusion of ['failure', 'skipped', 'cancelled']) {
    payload.jobs.at(-1).conclusion = conclusion;
    assert.equal(fullyTestedRun(retried, payload), false, conclusion);
  }
});

test('formatting after failed code still runs full CI; proven source equivalence skips it', async t => {
  const repo = repository(t);
  repo.write('app/src/a.ts', 'const x=1;'); const base = repo.commit();
  repo.write('app/src/a.ts', 'const x=2;'); repo.commit(); // Previous code push failed.
  repo.write('app/src/a.ts', 'const x = 2;\n'); const head = repo.commit();
  const event = join(repo.cwd, '.git/event.json'); writeFileSync(event, '{}');
  const env = { GITHUB_SHA: head, GITHUB_REPOSITORY: 'owner/repo', GH_TOKEN: 'test', GITHUB_EVENT_PATH: event,
    GITHUB_EVENT_NAME: 'push', GITHUB_REF_NAME: 'dev', GITHUB_RUN_ID: '3' };
  const r = run(1, base);
  const fetcher = async url => ({ ok: true, json: async () => url.pathname.endsWith('/jobs') ? jobs(r)
    : { workflow_runs: url.searchParams.has('head_sha') ? [] : [r] } });
  assert.deepEqual(await detectChanges(env, repo.cwd, fetcher), { run_full: true, deploy: true,
    reason: '1 meaningful, 0 formatting, 0 documentation paths' });
  repo.write('app/src/a.ts', 'const x = 1;\n'); env.GITHUB_SHA = repo.commit();
  const equivalent = await detectChanges(env, repo.cwd, fetcher);
  assert.equal(equivalent.run_full, false); assert.equal(equivalent.deploy, false);
  assert.equal((await detectChanges({ ...env, GITHUB_RUN_ATTEMPT: '2' }, repo.cwd, fetcher)).run_full, true);
  assert.equal((await detectChanges(env, repo.cwd, async () => ({ ok: false, status: 403 }))).run_full, true);
  assert.equal((await detectChanges({}, repo.cwd, fetcher)).run_full, true);
});

test('exact commit full CI can be reused across branches, keeping required runtime deployment', async t => {
  const repo = repository(t);
  repo.write('app/src/a.ts', 'const x=1;'); const base = repo.commit();
  repo.write('app/src/a.ts', 'const x=2;'); const head = repo.commit();
  const event = join(repo.cwd, '.git/event.json'); writeFileSync(event, '{}');
  const prior = run(1, base), exact = run(2, head);
  const env = { GITHUB_SHA: head, GITHUB_REPOSITORY: 'owner/repo', GH_TOKEN: 'test', GITHUB_EVENT_PATH: event,
    GITHUB_EVENT_NAME: 'push', GITHUB_REF_NAME: 'dev', GITHUB_RUN_ID: '3' };
  const fetcher = async url => ({ ok: true, json: async () => url.pathname.endsWith('/jobs')
    ? jobs(url.pathname.includes('/2/') ? exact : prior)
    : { workflow_runs: url.searchParams.has('head_sha') ? [exact] : [prior] } });
  const result = await detectChanges(env, repo.cwd, fetcher);
  assert.equal(result.run_full, false); assert.equal(result.deploy, true);
});

test('a merge push reuses its successful promotion PR but keeps the deployment delta', async t => {
  const repo = repository(t);
  repo.write('app/src/a.ts', 'const x=1;'); const base = repo.commit();
  repo.git('switch', '-c', 'feature');
  repo.write('app/src/a.ts', 'const x=2;'); const head = repo.commit();
  repo.git('switch', '-c', 'dev', base);
  repo.git('merge', '--no-ff', '-m', 'Merge tested promotion', head);
  const merged = repo.git('rev-parse', 'HEAD');
  const event = join(repo.cwd, '.git/event.json');
  writeFileSync(event, JSON.stringify({ before: base, after: merged }));
  const prior = run(1, head);
  const env = { GITHUB_SHA: merged, GITHUB_REPOSITORY: 'owner/repo', GH_TOKEN: 'test', GITHUB_EVENT_PATH: event,
    GITHUB_EVENT_NAME: 'push', GITHUB_REF_NAME: 'dev', GITHUB_RUN_ID: '2' };
  const fetcher = async url => ({ ok: true, json: async () => url.pathname.endsWith('/jobs') ? jobs(prior)
    : { workflow_runs: url.searchParams.get('event') === 'pull_request' ? [prior] : [] } });
  const result = await detectChanges(env, repo.cwd, fetcher);
  assert.equal(result.run_full, false);
  assert.equal(result.deploy, true);
  assert.match(result.reason, /Equivalent to tested ancestor/);
});

test('CI/test-only inputs validate without deployment, runtime/configuration inputs still deploy', () => {
  for (const file of ['.github/workflows/ci.yml', 'scripts/ci-changes.mjs', 'scripts/tests/ci-changes.test.mjs', 'app/tests/e2e/a.spec.ts']) {
    assert.equal(isDeploymentInput(file), false, file);
  }
  for (const file of ['functions/src/a.ts', 'app/src/App.tsx', 'shared/src/a.ts', 'firebase.json', 'package-lock.json', 'scripts/deploy-development.mjs']) {
    assert.equal(isDeploymentInput(file), true, file);
  }
});

test('quality gate rejects invalid promotion paths, failed detection, or failed suites', () => {
  const { 'promotion-policy': promotion, changes, checks, browser, 'quality-gate': gate, 'deploy-preview': deploy } = workflow.jobs;
  assert.equal(changes.needs, 'promotion-policy');
  assert.equal(promotion.permissions.actions, 'write');
  assert.match(promotion.steps[1].run, /select\(\.id < \$current and \.status != "completed"\)/);
  assert.match(promotion.steps[1].run, /select\(any\(\.pull_requests\[\]; \.number == \$pr\)\)/);
  assert.equal(changes.permissions.actions, 'read');
  assert.match(promotion.steps[0].run, /main\)\s+test "\$HEAD_REPOSITORY" = "\$REPOSITORY"\s+test "\$HEAD_REF" = staging/);
  assert.match(promotion.steps[0].run, /staging\)\s+test "\$HEAD_REPOSITORY" = "\$REPOSITORY"\s+test "\$HEAD_REF" = dev/);
  for (const [event, headRepository, head, base, success] of [
    ['push', '', '', '', true],
    ['pull_request', 'owner/repo', 'staging', 'main', true],
    ['pull_request', 'fork/repo', 'staging', 'main', false],
    ['pull_request', 'owner/repo', 'feature', 'main', false],
    ['pull_request', 'owner/repo', 'dev', 'staging', true],
    ['pull_request', 'fork/repo', 'dev', 'staging', false],
    ['pull_request', 'fork/repo', 'feature', 'dev', true],
  ]) {
    const result = spawnSync('bash', ['-c', promotion.steps[0].run], { env: { ...process.env,
      EVENT_NAME: event, REPOSITORY: 'owner/repo', HEAD_REPOSITORY: headRepository,
      HEAD_REF: head, BASE_REF: base } });
    assert.equal(result.status === 0, success, [event, headRepository, head, base].join('/'));
  }
  assert.equal(checks.if, "needs.changes.outputs.run_full == 'true'");
  assert.equal(browser.if, checks.if);
  assert.deepEqual(gate.needs, ['promotion-policy', 'changes', 'checks', 'browser']);
  assert.deepEqual(deploy.needs, ['changes', 'quality-gate']);
  assert.match(deploy.if, /needs.quality-gate.result == 'success'/);
  assert.match(deploy.if, /needs.changes.outputs.deploy == 'true'/);
  for (const [promotionResult, detect, full, build, browsers, success] of [
    ['success', 'success', 'true', 'success', 'success', true],
    ['success', 'success', 'false', 'skipped', 'skipped', true],
    ['failure', 'success', 'false', 'skipped', 'skipped', false],
    ['success', 'failure', 'false', 'skipped', 'skipped', false],
    ['success', 'cancelled', 'false', 'skipped', 'skipped', false],
    ['success', 'success', '', 'skipped', 'skipped', false],
    ['success', 'success', 'true', 'success', 'failure', false],
    ['success', 'success', 'true', 'skipped', 'skipped', false],
    ['success', 'success', 'false', 'success', 'failure', false],
  ]) {
    const result = spawnSync('bash', ['-c', gate.steps[0].run], { env: { ...process.env,
      PROMOTION_RESULT: promotionResult, CHANGES_RESULT: detect, RUN_FULL: full,
      CHECKS_RESULT: build, BROWSER_RESULT: browsers } });
    assert.equal(result.status === 0, success, [promotionResult, detect, full, build, browsers].join('/'));
  }
});
