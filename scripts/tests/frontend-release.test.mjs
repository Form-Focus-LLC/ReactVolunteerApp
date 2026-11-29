import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isFrontendOnly, changesSince, selectScope, verifyProductionRelease } from '../frontend-release-scope.mjs';
import { hostingConfig } from '../deploy-frontend.mjs';
import { parse } from 'yaml';

test('frontend workflow installs the browser required by desktop sign-in tests', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/deploy-frontend.yml', import.meta.url), 'utf8');
  const tools = readFileSync(new URL('../../.github/actions/prepare-test-tools/action.yml', import.meta.url), 'utf8');
  const install = workflow.indexOf('uses: ./.github/actions/prepare-test-tools');
  const desktopTests = workflow.indexOf('npm run test --workspace @watershed/desktop');
  assert.ok(install !== -1 && desktopTests > install, 'Chromium must be installed before desktop browser tests');
  assert.match(tools, /run: npx playwright install --with-deps chromium/);
});

test('emulator caches are primed and saved before the quality suites consume them', () => {
  const tools = readFileSync(new URL('../../.github/actions/prepare-test-tools/action.yml', import.meta.url), 'utf8');
  assert.match(tools, /path: ~\/\.cache\/firebase\/emulators/);
  assert.match(tools, /hashFiles\('node_modules\/firebase-tools\/lib\/emulator\/downloadableEmulatorInfo\.json'\)/);
  assert.match(tools, /path: ~\/\.cache\/ms-playwright/);
  assert.match(tools, /hashFiles\('node_modules\/playwright-core\/browsers\.json'\)/);
  const download = tools.indexOf('setup:emulators:firestore');
  const save = tools.indexOf('Save Firebase emulator binaries before tests');
  assert.ok(download !== -1 && save > download);
  assert.match(tools, /setup:emulators:storage/);
  assert.doesNotMatch(tools, /path:.*(?:\.firebase-config|\.secret|node_modules|\.config)/);
  for (const filename of ['ci.yml']) {
    const workflow = readFileSync(new URL(`../../.github/workflows/${filename}`, import.meta.url), 'utf8');
    const prepare = workflow.indexOf('uses: ./.github/actions/prepare-test-tools');
    const rules = workflow.indexOf('npm run test:rules');
    assert.ok(prepare !== -1 && rules > prepare, filename);
    assert.match(workflow, /uses: \.\/\.github\/actions\/prepare-test-tools\s+with:\s+emulators: 'true'/, filename);
  }
});

test('emulator suites share a non-cancelling queue independent of deployments', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const quality = workflow.slice(workflow.indexOf('  checks:'), workflow.indexOf('  quality-gate:'));
  const deploy = workflow.slice(workflow.indexOf('  deploy-preview:'));
  for (const gate of [quality]) {
    assert.match(gate, /group: ci-emulator-checks\s+queue: max\s+cancel-in-progress: false/);
  }
  assert.doesNotMatch(deploy, /group: ci-emulator-checks/);
  assert.match(deploy, /group: .*firebase-development-deploy/);
  assert.match(deploy, /cancel-in-progress: false/);
  assert.equal(workflow.indexOf('\nconcurrency:'), -1, 'workflow-level concurrency would queue checks behind deploys');
});

test('backend deployment reuses exact green main CI and keeps a narrow deploy preflight', () => {
  const source = readFileSync(new URL('../../.github/workflows/deploy-backend.yml', import.meta.url), 'utf8');
  const batchSource = readFileSync(new URL('../../.github/workflows/deploy-backend-batch.yml', import.meta.url), 'utf8');
  const workflow = parse(source);
  const batchWorkflow = parse(batchSource);
  assert.equal(workflow.jobs.verify.if, "github.ref == 'refs/heads/main'");
  assert.equal(workflow.jobs.verify.environment, 'production-backend');
  assert.deepEqual(workflow.concurrency, {group:'firebase-production-backend', 'cancel-in-progress':false});
  assert.match(source, /run: test "\$CONFIRMATION" = deploy-production-backend/);
  assert.doesNotMatch(source, /if:[^\n]*confirmation|continue-on-error/);
  assert.match(source, /branch=main -f head_sha="\$GITHUB_SHA" -f event=push -f status=success/);
  assert.match(source, /npm run build --workspace functions/);
  assert.match(source, /npm run verify:runtime-identities/);
  for (let batch = 1; batch <= 11; batch++) {
    const job = workflow.jobs[`batch-${batch}`];
    assert.equal(job.needs, batch === 1 ? 'verify' : `batch-${batch - 1}`);
    assert.equal(job.uses, './.github/workflows/deploy-backend-batch.yml');
    assert.equal(job.with.batch, batch);
  }
  assert.equal(workflow.jobs.policy.needs, 'batch-11');
  assert.equal(workflow.jobs.policy.environment, 'production-backend');
  assert.equal(workflow.jobs.policy.name, 'Verify and deploy production backend');
  assert.deepEqual(workflow.jobs.policy.steps.slice(-2).map(step => step.name),
    ['Verify deployed Functions and HTTP invocation policies', 'Deploy Firestore and Storage policy']);
  assert.match(source, /node scripts\/security-cloud\.mjs repair-http-invokers --apply/);
  assert.match(source, /node scripts\/security-cloud\.mjs verify-functions/);
  assert.match(source, /node scripts\/deploy-production-policy\.mjs --apply/);
  assert.equal(batchWorkflow.jobs.deploy.environment, 'production-backend');
  assert.match(batchWorkflow.jobs.deploy.if, /github\.workflow == 'Deploy Firebase Backend'.*github\.event_name == 'workflow_dispatch'.*github\.ref == 'refs\/heads\/main'/);
  assert.equal(batchWorkflow.on.workflow_call.inputs.batch.type, 'number');
  assert.match(batchSource, /--start-batch="\$BATCH" --stop-batch="\$BATCH"/);
  assert.match(batchSource, /git ls-remote origin refs\/heads\/main/);
  assert.match(batchSource, /google-github-actions\/auth@/);
  assert.doesNotMatch(source + batchSource, /npm run test:e2e|continue-on-error/);
});

test('every production frontend entry point requires exact main CI and backend attestation', () => {
  for (const filename of ['deploy-frontend.yml', 'deploy-hosting.yml']) {
    const workflow = readFileSync(new URL(`../../.github/workflows/${filename}`, import.meta.url), 'utf8');
    assert.match(workflow, /branch=main -f head_sha="\$GITHUB_SHA" -f event=push -f status=success/, filename);
    assert.match(workflow, /VERIFY_PRODUCTION_RELEASE: 'true'/, filename);
    assert.match(workflow, /node scripts\/frontend-release-scope\.mjs/, filename);
    assert.ok(workflow.indexOf('uses: actions/setup-node@') < workflow.indexOf('run: node scripts/frontend-release-scope.mjs'),
      `${filename}: select the project's Node version before running release helpers`);
  }
});

test('successful production deployments publish one serialized release stage', () => {
  const releaseSource = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
  const release = parse(releaseSource);
  assert.equal(release.on.workflow_call.inputs.component.type, 'string');
  assert.equal(release.on.push, undefined);
  assert.deepEqual(release.jobs.publish.concurrency,
    { group: 'tillery-production-release', queue: 'max', 'cancel-in-progress': false });
  assert.equal(release.jobs.publish.permissions, undefined);
  assert.equal(release.permissions.contents, 'write');
  assert.doesNotMatch(releaseSource, /npm run (?:ci|test:e2e|test:rules)/);
  for (const [filename, dependency, component] of [
    ['deploy-backend.yml', 'policy', 'backend'],
    ['deploy-hosting.yml', 'production', 'hosting'],
    ['deploy-frontend.yml', 'deploy', 'frontend'],
  ]) {
    const workflow = parse(readFileSync(new URL(`../../.github/workflows/${filename}`, import.meta.url), 'utf8'));
    assert.equal(workflow.jobs.release.needs, dependency, filename);
    assert.equal(workflow.jobs.release.uses, './.github/workflows/release.yml', filename);
    assert.equal(workflow.jobs.release.with.component, component, filename);
    assert.equal(workflow.jobs.release.permissions.contents, 'write', filename);
  }
  const frontend = parse(readFileSync(new URL('../../.github/workflows/deploy-frontend.yml', import.meta.url), 'utf8'));
  assert.equal(frontend.jobs.release.if, "github.ref == 'refs/heads/main'");
});

test('browser artifacts are retained after failures and cancellation', () => {
  for (const filename of ['ci.yml']) {
    const workflow = readFileSync(new URL(`../../.github/workflows/${filename}`, import.meta.url), 'utf8');
    assert.match(workflow, /if: \$\{\{ failure\(\) \|\| cancelled\(\) \|\| steps\.isolated\.outcome == 'failure' \}\}/, filename);
    assert.match(workflow, /app\/playwright-report\//, filename);
    assert.match(workflow, /app\/test-results\//, filename);
    assert.match(workflow, /app\/test-results-isolated\//, filename);
  }
});

test('only the isolated mailing check can fail without blocking CI', () => {
  for (const filename of ['ci.yml']) {
    const workflow = parse(readFileSync(new URL(`../../.github/workflows/${filename}`, import.meta.url), 'utf8'));
    const gate = workflow.jobs.browser;
    const nonblocking = gate.steps.filter(step => step['continue-on-error']);
    assert.equal(nonblocking.length, 1, filename);
    assert.equal(nonblocking[0].id, 'isolated', filename);
    assert.equal(nonblocking[0].env.E2E_ISOLATED_MAILING, 'true', filename);
    assert.equal(nonblocking[0].run, 'node app/scripts/run-e2e.mjs --use-prepared', filename);
    const main = gate.steps.findIndex(step => step.id === 'browser');
    assert.ok(main !== -1 && main < gate.steps.indexOf(nonblocking[0]), filename);
    assert.equal(gate.steps[main]['continue-on-error'], undefined, filename);
  }
});

test('only explicit frontend paths qualify', () => {
  assert.equal(isFrontendOnly(['app/src/components/shared/Markdown.tsx', 'app/tests/integration/markdownRender.test.tsx']), true);
  assert.equal(isFrontendOnly(['app/public/logo.svg', 'app/index.html']), true);
  for (const file of ['functions/src/index.ts', 'shared/src/index.ts', 'package-lock.json', 'app/package.json',
    'firebase.json', 'firebase_rules/storage.rules', '.github/workflows/ci.yml', 'scripts/deploy-frontend.mjs', 'unknown']) {
    assert.equal(isFrontendOnly(['app/src/index.css', file]), false, file);
  }
  assert.equal(isFrontendOnly([]), false);
});

test('diff includes both sides of a rename and rejects invalid revisions', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'frontend-scope-test-'));
  const git = (...args) => execFileSync('git', args, {cwd:dir, encoding:'utf8'}).trim();
  try {
    git('init', '-q');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'user.name', 'Test');
    mkdirSync(path.join(dir, 'shared'));
    mkdirSync(path.join(dir, 'app/src'), {recursive:true});
    writeFileSync(path.join(dir, 'shared/example.ts'), 'export const value = 1;\n');
    git('add', '.'); git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    git('mv', 'shared/example.ts', 'app/src/example.ts'); git('commit', '-qm', 'move');
    const head = git('rev-parse', 'HEAD');
    assert.deepEqual(changesSince(base, head, dir).sort(), ['app/src/example.ts', 'shared/example.ts']);
    assert.equal(isFrontendOnly(changesSince(base, head, dir)), false);
    assert.throws(() => changesSince('--output=/tmp/no', head, dir));
    assert.throws(() => changesSince(head, base, dir));
  } finally { rmSync(dir, {recursive:true, force:true}); }
});

test('missing, unavailable, or untrusted history falls back to a full deployment', async t => {
  assert.equal(await selectScope({GITHUB_REF:'refs/heads/main'}), false);
  const env = {GITHUB_REF:'refs/heads/dev', GITHUB_REPOSITORY:'owner/repo', GITHUB_RUN_ID:'2', GITHUB_SHA:'a'.repeat(40)};
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url.searchParams.get('status'), 'success');
    assert.equal(url.searchParams.get('event'), 'push');
    return {ok:true, json:async () => ({workflow_runs:[{id:2, head_sha:env.GITHUB_SHA}, {id:1, head_sha:'invalid'}]})};
  });
  assert.equal(await selectScope(env), false);
  globalThis.fetch.mock.mockImplementation(async () => ({ok:false, status:403}));
  assert.equal(await selectScope(env), false);
});

test('successful ancestor comparison preserves backend work left by failed deployments', async t => {
  const env = {GITHUB_REF:'refs/heads/dev', GITHUB_REPOSITORY:'owner/repo', GITHUB_RUN_ID:'3', GITHUB_SHA:'c'.repeat(40)};
  const base = 'a'.repeat(40);
  t.mock.method(globalThis, 'fetch', async () => ({ok:true, json:async () => ({workflow_runs:[
    {id:2, head_sha:'b'.repeat(40)}, {id:1, head_sha:base},
  ]})}));
  const diff = (from, to) => {
    assert.equal(to, env.GITHUB_SHA);
    if (from !== base) throw new Error('Not an ancestor');
    return ['app/src/index.css', 'functions/src/index.ts'];
  };
  assert.equal(await selectScope(env, diff), false);
  assert.equal(await selectScope(env, () => ['app/src/index.css']), true);
});

test('production requires exact backend attestation or a frontend-only delta from one', async t => {
  const env = {GITHUB_REF:'refs/heads/main', GITHUB_REPOSITORY:'owner/repo', GITHUB_SHA:'c'.repeat(40), GH_TOKEN:'test'};
  const base = 'a'.repeat(40);
  const successfulJobs = (sha, runAttempt = 1, staged = false) => ({total_count:1, jobs:[{
    name:'Verify and deploy production backend', status:'completed', conclusion:'success', head_sha:sha, run_attempt:runAttempt, steps:[
      {name:staged ? 'Verify deployed Functions and HTTP invocation policies' : 'Deploy Functions in reviewed batches',
        status:'completed', conclusion:'success'},
      {name:'Deploy Firestore and Storage policy', status:'completed', conclusion:'success'},
    ],
  }]});
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname.endsWith('/deploy-backend.yml/runs')) {
      assert.equal(url.searchParams.get('event'), 'workflow_dispatch');
      return {ok:true, json:async () => ({workflow_runs:[{id:10, head_sha:base, run_attempt:1}]})};
    }
    assert.match(url.pathname, /actions\/runs\/10\/jobs$/);
    assert.equal(url.searchParams.get('filter'), 'latest');
    return {ok:true, json:async () => successfulJobs(base)};
  });
  assert.equal(await verifyProductionRelease(env, (from, to) => {
    assert.equal(from, base); assert.equal(to, env.GITHUB_SHA);
    return ['app/src/index.css'];
  }), true);
  assert.equal(await verifyProductionRelease(env, () => ['app/src/index.css', 'functions/src/index.ts']), false);

  globalThis.fetch.mock.mockImplementation(async url => url.pathname.endsWith('/deploy-backend.yml/runs')
    ? {ok:true, json:async () => ({workflow_runs:[{id:11, head_sha:env.GITHUB_SHA, run_attempt:2}]})}
    : {ok:true, json:async () => successfulJobs(env.GITHUB_SHA, 2, true)});
  assert.equal(await verifyProductionRelease(env, () => { throw new Error('Exact attestations need no diff'); }), true);

  globalThis.fetch.mock.mockImplementation(async url => url.pathname.endsWith('/deploy-backend.yml/runs')
    ? {ok:true, json:async () => ({workflow_runs:[{id:12, head_sha:env.GITHUB_SHA, run_attempt:1}]})}
    : {ok:true, json:async () => ({total_count:1, jobs:[{name:'Verify and deploy production backend', status:'completed', conclusion:'skipped', head_sha:env.GITHUB_SHA, run_attempt:1, steps:[]}]})});
  await assert.rejects(() => verifyProductionRelease(env), /No successful ancestral production backend deployment/);
  globalThis.fetch.mock.mockImplementation(async url => url.pathname.endsWith('/deploy-backend.yml/runs')
    ? {ok:true, json:async () => ({workflow_runs:[{id:13, head_sha:env.GITHUB_SHA, run_attempt:1}]})}
    : {ok:true, json:async () => {
      const payload = successfulJobs(env.GITHUB_SHA);
      payload.jobs[0].steps.pop();
      return payload;
    }});
  await assert.rejects(() => verifyProductionRelease(env), /No successful ancestral production backend deployment/);

  globalThis.fetch.mock.mockImplementation(async url => url.pathname.endsWith('/deploy-backend.yml/runs')
    ? {ok:true, json:async () => ({workflow_runs:[{id:14, head_sha:env.GITHUB_SHA, run_attempt:1}]})}
    : {ok:true, json:async () => {
      const payload = successfulJobs(env.GITHUB_SHA);
      payload.jobs[0].steps.push({...payload.jobs[0].steps[0]});
      return payload;
    }});
  await assert.rejects(() => verifyProductionRelease(env), /No successful ancestral production backend deployment/);

  globalThis.fetch.mock.mockImplementation(async url => url.pathname.endsWith('/deploy-backend.yml/runs')
    ? {ok:true, json:async () => ({workflow_runs:[{id:15, head_sha:env.GITHUB_SHA, run_attempt:1}]})}
    : {ok:true, json:async () => ({total_count:2, jobs:successfulJobs(env.GITHUB_SHA).jobs})});
  await assert.rejects(() => verifyProductionRelease(env), /incomplete page/);
  globalThis.fetch.mock.mockImplementation(async url => url.pathname.endsWith('/deploy-backend.yml/runs')
    ? {ok:true, json:async () => ({workflow_runs:[{id:16, head_sha:env.GITHUB_SHA, run_attempt:1}]})}
    : {ok:false, status:403});
  await assert.rejects(() => verifyProductionRelease(env), /returned 403/);
});

const base = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8'));
const production = {
  FIREBASE_PROJECT_ID:'tillerystreettrail', VITE_FIREBASE_PROJECT_ID:'tillerystreettrail',
  VITE_FIREBASE_AUTH_DOMAIN:'tillerystreettrail.firebaseapp.com',
  VITE_FIREBASE_STORAGE_BUCKET:'tillerystreettrail.firebasestorage.app',
  VITE_FIREBASE_API_KEY:'test', VITE_FIREBASE_APP_ID:'test', VITE_FIREBASE_MESSAGING_SENDER_ID:'test', VITE_RECAPTCHA_SITE_KEY:'test',
};
const development = {
  ...production, FIREBASE_PROJECT_ID:'tillerystreettrail-dev', VITE_FIREBASE_PROJECT_ID:'tillerystreettrail-dev',
  VITE_FIREBASE_AUTH_DOMAIN:'tillerystreettrail-dev.firebaseapp.com',
  VITE_FIREBASE_STORAGE_BUCKET:'tillerystreettrail-dev.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID:'274454283920', VITE_FIREBASE_APP_ID:'1:274454283920:web:test',
  VITE_RECAPTCHA_PROVIDER:'enterprise', VITE_FIREBASE_VAPID_KEY:Buffer.from([4, ...Array(64).fill(1)]).toString('base64url'),
};

test('production config contains only Hosting and preserves build and security headers', () => {
  const result = hostingConfig(base, production);
  assert.deepEqual(Object.keys(result), ['hosting']);
  assert.equal(result.hosting.site, 'tillerystreettrail');
  assert.deepEqual(result.hosting.headers, base.hosting.headers);
  assert.deepEqual(result.hosting.predeploy, base.hosting.predeploy);
  assert.equal(base.hosting.site, undefined, 'source config is not mutated');
});

test('development config pins the dev site and function CSP without backend deployment targets', () => {
  const result = hostingConfig(base, development);
  assert.deepEqual(Object.keys(result), ['hosting']);
  assert.equal(result.hosting.site, 'tillerystreettrail-dev');
  assert.ok(JSON.stringify(result).includes('https://us-central1-tillerystreettrail-dev.cloudfunctions.net'));
  assert.ok(!JSON.stringify(result).includes('https://us-central1-tillerystreettrail.cloudfunctions.net'));
});

test('cross-project, emulator, insecure-verification, and missing settings fail closed', () => {
  for (const overrides of [{FIREBASE_PROJECT_ID:'unknown'}, {VITE_FIREBASE_PROJECT_ID:'tillerystreettrail-dev'},
    {VITE_FIREBASE_AUTH_DOMAIN:'wrong'}, {VITE_FIREBASE_STORAGE_BUCKET:'wrong'}, {VITE_FIREBASE_API_KEY:''},
    {VITE_USE_FIREBASE_EMULATORS:'true'}, {VITE_LOCAL_EMAIL_AUTO_VERIFY:'true'}]) {
    assert.throws(() => hostingConfig(base, {...production, ...overrides}));
  }
  assert.throws(() => hostingConfig(base, {...development, VITE_RECAPTCHA_PROVIDER:'v3'}));
});

// A partial rerun must never compile a different bundle or skip required suites.
test('browser files run serially from a reusable build and all gate deployment', () => {
  const workflow = parse(readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'));
  const {checks, browser, 'quality-gate': gate} = workflow.jobs;
  for (const job of [checks, browser]) {
    assert.deepEqual(job.concurrency, {group:'ci-emulator-checks', queue:'max', 'cancel-in-progress':false});
  }
  assert.deepEqual(browser.needs, ['changes', 'checks']);
  assert.equal(browser.strategy['max-parallel'], 1);
  assert.equal(browser.strategy['fail-fast'], false);
  const files = readdirSync(new URL('../../app/tests/e2e/', import.meta.url))
    .filter(name => name.endsWith('.spec.ts')).map(name => name.replace('.spec.ts', '')).sort();
  const entries = browser.strategy.matrix.include;
  assert.deepEqual([...new Set(entries.map(entry => entry.file.replace('.spec.ts', '')))].sort(), files);
  assert.deepEqual(entries.filter(entry => entry.file === 'callable-functions.spec.ts').map(entry => entry.shard),
    ['1/5', '2/5', '3/5', '4/5', '5/5']);
  assert.deepEqual(gate.needs, ['promotion-policy', 'changes', 'checks', 'browser']);
  assert.match(gate.if, /always\(\)/);
  assert.match(gate.steps[0].run, /PROMOTION_RESULT.*success/);
  assert.match(gate.steps[0].run, /CHECKS_RESULT.*success.*BROWSER_RESULT.*success/);
  const upload = checks.steps.find(step => step.name === 'Save browser build for retries');
  const download = browser.steps.find(step => step.name === "Restore this run's verified browser build");
  assert.equal(upload.with.name, download.with.name);
  assert.match(upload.with.name, /github.sha/);
  assert.match(upload.with.path, /functions\/src\/generatedConfig.ts/);
  assert.deepEqual(workflow.jobs['deploy-preview'].needs, ['changes', 'quality-gate']);
  assert.match(workflow.jobs['deploy-preview'].if, /refs\/heads\/staging.*vars\.STAGING_AUTODEPLOY_ENABLED == 'true'/s);
  const staging = workflow.jobs['deploy-preview'].steps.find(step => step.name === 'Deploy stable staging preview channel');
  assert.equal(staging.if, "github.ref == 'refs/heads/staging'");
  assert.equal(staging.run.trim(), 'npm run deploy:dev -- --apply --hosting-only --preview-channel=staging');
  assert.doesNotMatch(browser.steps.map(step => step.run || '').join('\n'), /npm run (build|lint|typecheck|test:coverage|test:rules)/);
});
