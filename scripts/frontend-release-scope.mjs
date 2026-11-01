import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Deliberately narrow: dependencies, shared code, rules, configuration, and
// workflow changes always take the full deployment path.
export function isFrontendOnly(files) {
  return files.length > 0 && files.every(file =>
    ['app/src/', 'app/public/', 'app/tests/unit/', 'app/tests/integration/'].some(prefix => file.startsWith(prefix))
    || file === 'app/index.html');
}

export function changesSince(base, head, cwd = process.cwd()) {
  const sha = /^[a-f0-9]{40}$/;
  if (!sha.test(base) || !sha.test(head)) throw new Error('Expected full commit SHAs');
  execFileSync('git', ['merge-base', '--is-ancestor', base, head], {cwd, stdio:'pipe'});
  return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, head], {cwd, encoding:'utf8'})
    .split('\0').filter(Boolean);
}

export async function selectScope(env = process.env, diff = changesSince) {
  // Comparing to the previous push would miss backend work from failed runs.
  // A successful push CI run includes its completed dev deployment.
  if (env.GITHUB_REF !== 'refs/heads/dev') return false;
  const url = new URL(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs`);
  url.search = new URLSearchParams({branch:'dev', event:'push', status:'success', per_page:'100'}).toString();
  try {
    const response = await fetch(url, {headers:{Authorization:`Bearer ${env.GH_TOKEN}`, Accept:'application/vnd.github+json'}, signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error(`CI history lookup returned ${response.status}`);
    const {workflow_runs: runs} = await response.json();
    for (const run of runs) {
      if (String(run.id) === env.GITHUB_RUN_ID || run.head_sha === env.GITHUB_SHA) continue;
      try {
        const files = diff(run.head_sha, env.GITHUB_SHA);
        console.log(`Deployment baseline: successful CI ${run.id} (${run.head_sha}); ${files.length} changed paths.`);
        return isFrontendOnly(files);
      } catch {
        // A force-pushed/non-ancestor run is not a safe baseline.
      }
    }
  } catch (error) {
    console.warn(`Cannot establish a frontend-only release: ${error.message}`);
  }
  console.log('No verified deployment baseline; using the full deployment.');
  return false;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const frontendOnly = await selectScope();
  console.log(`Frontend-only deployment: ${frontendOnly}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `frontend_only=${frontendOnly}\n`);
}
