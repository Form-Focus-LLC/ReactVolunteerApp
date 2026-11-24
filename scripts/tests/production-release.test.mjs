import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nextPatchTag, previousPublishedTag, publishProductionRelease, releaseMarker,
} from '../publish-production-release.mjs';

const sha = 'a'.repeat(40);
const env = {
  GITHUB_REPOSITORY: 'Form-Focus-LLC/ReactVolunteerApp',
  GITHUB_SHA: sha,
  GITHUB_RUN_ID: '12345',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  RELEASE_COMPONENT: 'hosting',
  GH_TOKEN: 'fake-token',
};

function response(value, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => value,
    text: async () => JSON.stringify(value),
  };
}

test('patch versions sort numerically and ignore non-release tags', () => {
  assert.equal(nextPatchTag(['v1.9.12', 'v1.10.0', 'v2.0.0-beta', 'notes']), 'v1.10.1');
  assert.equal(nextPatchTag([]), 'v1.0.0');
  assert.equal(previousPublishedTag([
    { tag_name: 'v1.9.0', draft: false, prerelease: false },
    { tag_name: 'v1.10.0', draft: false, prerelease: false },
    { tag_name: 'v3.0.0', draft: true, prerelease: false },
  ]), 'v1.10.0');
});

test('publishes the deployed SHA with generated notes and a branded title', async () => {
  const requests = [];
  const result = await publishProductionRelease({ env, fetchImpl: async (url, options) => {
    const route = new URL(url).pathname + new URL(url).search;
    requests.push({ route, method: options.method, body: options.body && JSON.parse(options.body) });
    if (route.endsWith('/releases?per_page=100&page=1')) return response([
      { tag_name: 'v1.1.0', body: '', draft: false, prerelease: false },
    ]);
    if (route.endsWith('/tags?per_page=100&page=1')) return response([{ name: 'v1.1.0' }]);
    if (route.endsWith('/releases/generate-notes')) return response({ body: '## Changes\n- New homepage' });
    if (route.endsWith('/releases')) return response({ tag_name: 'v1.1.1', target_commitish: sha,
      html_url: 'https://github.com/Form-Focus-LLC/ReactVolunteerApp/releases/tag/v1.1.1' }, 201);
    throw new Error(`Unexpected route ${route}`);
  } });
  assert.equal(result.tag, 'v1.1.1');
  assert.equal(result.alreadyPublished, false);
  assert.equal(requests[2].body.previous_tag_name, 'v1.1.0');
  assert.equal(requests[3].body.target_commitish, sha);
  assert.equal(requests[3].body.name, 'Friends of Tillery Fields v1.1.1');
  assert.match(requests[3].body.body, /## Changes\n- New homepage/);
  assert.match(requests[3].body.body, /tillery-production-release:12345:hosting/);
});

test('rerunning a completed release does not create a second tag', async () => {
  const routes = [];
  const result = await publishProductionRelease({ env, fetchImpl: async (url) => {
    routes.push(new URL(url).pathname);
    return response([{ tag_name: 'v1.1.1', target_commitish: sha,
      html_url: 'https://example.test/release', body: releaseMarker('12345', 'hosting') }]);
  } });
  assert.equal(result.alreadyPublished, true);
  assert.equal(routes.length, 1);
});

test('refuses a release outside a manual production deployment before calling GitHub', async () => {
  await assert.rejects(() => publishProductionRelease({
    env: { ...env, GITHUB_REF: 'refs/heads/dev' },
    fetchImpl: () => { throw new Error('GitHub should not be called'); },
  }), /manual main-branch deployment/);
});

test('a failed GitHub publication fails the deployment release job', async () => {
  await assert.rejects(() => publishProductionRelease({ env, fetchImpl: async url => {
    const route = new URL(url).pathname;
    if (url.includes('?per_page=')) return response([]);
    if (route.endsWith('/generate-notes')) return response({ body: 'Reviewed changes' });
    return response({ message: 'Temporary GitHub outage' }, 503);
  } }), /POST \/releases failed \(503\)/);
});

test('a conflicting run marker cannot bless another commit or an unpublished release', async () => {
  for (const overrides of [{ target_commitish: 'b'.repeat(40) }, { draft: true }, { prerelease: true }]) {
    await assert.rejects(() => publishProductionRelease({ env, fetchImpl: async () => response([
      { tag_name: 'v1.1.1', target_commitish: sha, body: releaseMarker(env.GITHUB_RUN_ID, env.RELEASE_COMPONENT), draft: false, prerelease: false, ...overrides },
    ]) }), /different commit|not a published production release/);
  }
});

test('each distinct successful deployment creates its own version and records the deployment run', async () => {
  const posted = [];
  const result = await publishProductionRelease({ env: { ...env, GITHUB_RUN_ID: '12346' }, fetchImpl: async (url, options) => {
    const route = new URL(url).pathname;
    if (url.includes('/releases?')) return response([{ tag_name: 'v1.1.1', target_commitish: sha, draft: false, prerelease: false, body: releaseMarker('12345', 'hosting') }]);
    if (url.includes('/tags?')) return response([{ name: 'v1.1.1' }]);
    if (route.endsWith('/generate-notes')) return response({ body: '' });
    posted.push(JSON.parse(options.body));
    return response({ ...posted[0], html_url: 'https://example.test/v1.1.2' }, 201);
  } });
  assert.equal(result.tag, 'v1.1.2');
  assert.equal(posted[0].draft, false);
  assert.equal(posted[0].prerelease, false);
  assert.equal(posted[0].make_latest, 'true');
  assert.match(posted[0].body, /actions\/runs\/12346/);
});

test('version allocation includes every page of tags', async () => {
  const result = await publishProductionRelease({ env, fetchImpl: async (url, options) => {
    if (url.includes('/releases?')) return response([]);
    if (url.includes('/tags?per_page=100&page=1')) return response(Array.from({ length: 100 }, (_, i) => ({ name: `archive-${i}` })));
    if (url.includes('/tags?per_page=100&page=2')) return response([{ name: 'v1.25.99' }]);
    if (url.endsWith('/generate-notes')) return response({ body: 'Release notes' });
    return response({ ...JSON.parse(options.body), html_url: 'https://example.test/release' }, 201);
  } });
  assert.equal(result.tag, 'v1.25.100');
});

test('every production deployment must call the required release workflow after successful deployment', async () => {
  const { readFileSync } = await import('node:fs');
  const { parse } = await import('yaml');
  for (const [file, dependency, component] of [
    ['deploy-backend.yml', 'policy', 'backend'],
    ['deploy-frontend.yml', 'deploy', 'frontend'],
    ['deploy-hosting.yml', 'production', 'hosting'],
  ]) {
    const workflow = parse(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8'));
    const release = workflow.jobs.release;
    assert.equal(release.uses, './.github/workflows/release.yml', file);
    assert.equal(release.needs, dependency, file);
    assert.equal(release.with.component, component, file);
    assert.notEqual(release['continue-on-error'], true, file);
    assert.ok(!release.if || release.if === "github.ref == 'refs/heads/main'", file);
    assert.equal(release.permissions.contents, 'write', file);
    assert.notEqual(workflow.jobs[dependency]['continue-on-error'], true, file);
  }
  const publisher = parse(readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8')).jobs.publish;
  assert.equal(publisher.concurrency['cancel-in-progress'], false);
  assert.equal(publisher.concurrency.group, 'tillery-production-release');
  assert.ok(publisher.steps.some(step => step.run === 'node scripts/publish-production-release.mjs' && !step['continue-on-error']));
});
