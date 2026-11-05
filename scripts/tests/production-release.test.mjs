import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nextPatchTag, previousPublishedTag, publishProductionRelease, releaseMarker,
} from '../publish-production-release.mjs';

const sha = 'a'.repeat(40);
const env = {
  GITHUB_REPOSITORY: 'mjohnsonatx/ReactVolunteerApp',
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
      html_url: 'https://github.com/mjohnsonatx/ReactVolunteerApp/releases/tag/v1.1.1' }, 201);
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
