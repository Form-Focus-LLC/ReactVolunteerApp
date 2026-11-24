import { fileURLToPath } from 'node:url';
import path from 'node:path';

const versionPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const components = new Set(['backend', 'frontend', 'hosting']);

function versionParts(tag) {
  const match = versionPattern.exec(tag);
  return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

export function nextPatchTag(tags) {
  const versions = tags.filter(tag => versionParts(tag)).sort(compareVersions);
  if (!versions.length) return 'v1.0.0';
  const [major, minor, patch] = versionParts(versions.at(-1));
  if (!Number.isSafeInteger(patch + 1)) throw new Error('Patch version is exhausted.');
  return `v${major}.${minor}.${patch + 1}`;
}

export function previousPublishedTag(releases) {
  const versions = releases
    .filter(release => !release.draft && !release.prerelease && versionParts(release.tag_name))
    .map(release => release.tag_name)
    .sort(compareVersions);
  return versions.at(-1);
}

export function releaseMarker(runId, component) {
  return `<!-- tillery-production-release:${runId}:${component} -->`;
}

export function releaseBody({ component, repository, sha, runId, previousTag, generatedNotes }) {
  const changeLog = generatedNotes?.trim() ||
    (previousTag ? `No source changes since ${previousTag}.` : 'Initial production release.');
  return [
    '## Production deployment',
    '',
    `- Component: ${component}`,
    `- Commit: [\`${sha.slice(0, 12)}\`](https://github.com/${repository}/commit/${sha})`,
    `- Deployment run: [${runId}](https://github.com/${repository}/actions/runs/${runId})`,
    '',
    changeLog,
    '',
    releaseMarker(runId, component),
    '',
  ].join('\n');
}

export async function publishProductionRelease({ env = process.env, fetchImpl = fetch } = {}) {
  const repository = env.GITHUB_REPOSITORY;
  const sha = env.GITHUB_SHA;
  const runId = env.GITHUB_RUN_ID;
  const component = env.RELEASE_COMPONENT;
  const token = env.GH_TOKEN;
  if (env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_EVENT_NAME !== 'workflow_dispatch') {
    throw new Error('A production release requires a manual main-branch deployment.');
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '') || !/^[a-f0-9]{40}$/.test(sha || '') ||
      !/^\d+$/.test(runId || '') || !components.has(component) || !token) {
    throw new Error('Missing or invalid production release context.');
  }

  const endpoint = `https://api.github.com/repos/${repository}`;
  async function api(route, { method = 'GET', body } = {}) {
    const response = await fetchImpl(`${endpoint}${route}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`GitHub API ${method} ${route} failed (${response.status}): ${detail}`);
    }
    return response.json();
  }

  async function listAll(route) {
    const items = [];
    for (let page = 1; ; page++) {
      const batch = await api(`${route}?per_page=100&page=${page}`);
      if (!Array.isArray(batch)) throw new Error(`GitHub API ${route} did not return a list.`);
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  }

  const releases = await listAll('/releases');
  const marker = releaseMarker(runId, component);
  const existing = releases.find(release => release.body?.includes(marker));
  if (existing) {
    if (existing.draft || existing.prerelease) throw new Error(`Release ${existing.tag_name} is not a published production release.`);
    if (existing.target_commitish !== sha) {
      throw new Error(`Release ${existing.tag_name} already records this run with a different commit.`);
    }
    return { tag: existing.tag_name, url: existing.html_url, alreadyPublished: true };
  }

  const tags = await listAll('/tags');
  const tag = nextPatchTag(tags.map(item => item.name));
  const previousTag = previousPublishedTag(releases);
  const generated = await api('/releases/generate-notes', {
    method: 'POST',
    body: {
      tag_name: tag,
      target_commitish: sha,
      ...(previousTag ? { previous_tag_name: previousTag } : {}),
    },
  });
  const created = await api('/releases', {
    method: 'POST',
    body: {
      tag_name: tag,
      target_commitish: sha,
      name: `Friends of Tillery Fields ${tag}`,
      body: releaseBody({ component, repository, sha, runId, previousTag, generatedNotes: generated.body }),
      draft: false,
      prerelease: false,
      make_latest: 'true',
    },
  });
  if (created.tag_name !== tag || created.target_commitish !== sha) {
    throw new Error('GitHub returned a release for the wrong tag or commit.');
  }
  return { tag, url: created.html_url, alreadyPublished: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await publishProductionRelease();
    process.stdout.write(`${result.alreadyPublished ? 'Already published' : 'Published'} ${result.tag}: ${result.url}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
