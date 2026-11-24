import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isNonCodePath } from './ci-change-policy.mjs';

// Deliberately narrow: dependencies, shared code, rules, configuration, and
// workflow changes always take the full deployment path.
export function isFrontendOnly(files) {
  return files.length > 0 && files.every(file =>
    isNonCodePath(file) || ['app/src/', 'app/public/', 'app/tests/unit/', 'app/tests/integration/'].some(prefix => file.startsWith(prefix))
    || file === 'app/index.html');
}

export function changesSince(base, head, cwd = process.cwd()) {
  const sha = /^[a-f0-9]{40}$/;
  if (!sha.test(base) || !sha.test(head)) throw new Error('Expected full commit SHAs');
  execFileSync('git', ['merge-base', '--is-ancestor', base, head], {cwd, stdio:'pipe'});
  return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, head], {cwd, encoding:'utf8'})
    .split('\0').filter(Boolean);
}

const backendJobName = 'Verify and deploy production backend';
const backendApplyStepSets = [
  // Keep recognizing protected deployments made before backend stages split.
  ['Deploy Functions in reviewed batches', 'Deploy Firestore and Storage policy'],
  // The new policy job depends on all eleven successful Functions batch jobs.
  ['Verify deployed Functions and HTTP invocation policies', 'Deploy Firestore and Storage policy'],
];

async function hasSuccessfulBackendDeployment(env, run) {
  const runId = Number(run.id);
  if (!Number.isSafeInteger(runId) || runId <= 0) throw new Error('Backend deployment history returned an invalid run ID');
  const url = new URL(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/runs/${runId}/jobs`);
  url.search = new URLSearchParams({filter:'latest', per_page:'100'}).toString();
  const response = await fetch(url, {
    headers:{Authorization:`Bearer ${env.GH_TOKEN}`, Accept:'application/vnd.github+json'},
    signal:AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Backend deployment job lookup returned ${response.status}`);
  const payload = await response.json();
  if (!payload || !Array.isArray(payload.jobs) || !Number.isInteger(payload.total_count)) {
    throw new Error('Backend deployment job lookup returned malformed data');
  }
  if (payload.jobs.length !== payload.total_count) {
    throw new Error('Backend deployment job lookup returned an incomplete page');
  }
  const matches = payload.jobs.filter(job => job.name === backendJobName);
  if (matches.length !== 1) return false;
  const job = matches[0];
  if (job.status !== 'completed' || job.conclusion !== 'success'
      || job.head_sha !== run.head_sha || job.run_attempt !== run.run_attempt) return false;
  if (!Array.isArray(job.steps)) throw new Error('Backend deployment job lookup omitted deployment steps');
  return backendApplyStepSets.some(names => names.every(name => {
    const steps = job.steps.filter(step => step.name === name);
    return steps.length === 1 && steps[0].status === 'completed' && steps[0].conclusion === 'success';
  }));
}

export async function selectScope(env = process.env, diff = changesSince) {
  // Comparing to the previous push would miss backend work from failed runs.
  // A successful push CI either completed its dev deployment or proved there
  // were no deployment inputs changed since a fully tested successful ancestor.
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

export async function verifyProductionRelease(env = process.env, diff = changesSince) {
  if (env.GITHUB_REF !== 'refs/heads/main') throw new Error('Production release verification requires main.');
  const url = new URL(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/deploy-backend.yml/runs`);
  url.search = new URLSearchParams({branch:'main', event:'workflow_dispatch', status:'success', per_page:'100'}).toString();
  const response = await fetch(url, {
    headers:{Authorization:`Bearer ${env.GH_TOKEN}`, Accept:'application/vnd.github+json'},
    signal:AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Backend deployment history lookup returned ${response.status}`);
  const {workflow_runs: runs} = await response.json();
  for (const run of runs) {
    if (run.head_sha === env.GITHUB_SHA) {
      if (await hasSuccessfulBackendDeployment(env, run)) {
        console.log(`Exact backend deployment attestation: run ${run.id} (${run.head_sha}).`);
        return true;
      }
      console.warn(`Ignoring backend workflow ${run.id}: deploy job or apply steps did not succeed.`);
      continue;
    }
    let files;
    try {
      files = diff(run.head_sha, env.GITHUB_SHA);
    } catch {
      // Ignore deleted/force-pushed/non-ancestor deployment history.
      continue;
    }
    console.log(`Production backend baseline: successful deployment ${run.id} (${run.head_sha}); ${files.length} changed paths.`);
    if (!isFrontendOnly(files)) return false;
    if (await hasSuccessfulBackendDeployment(env, run)) return true;
    console.warn(`Ignoring backend workflow ${run.id}: deploy job or apply steps did not succeed.`);
  }
  throw new Error('No successful ancestral production backend deployment could be verified.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.VERIFY_PRODUCTION_RELEASE === 'true') {
    const safe = await verifyProductionRelease();
    if (!safe) throw new Error('Production contains backend, rules, dependency, configuration, or unknown changes not covered by the last successful backend deployment.');
    console.log('Production Hosting release is covered by backend attestation or a proven frontend-only delta.');
  } else {
    const frontendOnly = await selectScope();
    console.log(`Frontend-only deployment: ${frontendOnly}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `frontend_only=${frontendOnly}\n`);
  }
}
