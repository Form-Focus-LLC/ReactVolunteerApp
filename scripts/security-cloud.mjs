import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { OAuth2Client } from 'google-auth-library';

const require = createRequire(import.meta.url);
const cliAuth = require('firebase-tools/lib/auth.js');
const cliApi = require('firebase-tools/lib/api.js');
const project = 'tillerystreettrail';
const projectNumber = '224851969688';
const region = 'us-central1';
const bucket = `${project}.firebasestorage.app`;
const compute = `${projectNumber}-compute@developer.gserviceaccount.com`;
const ids = ['data', 'identity', 'media', 'polls', 'appcheck'];
const email = id => `tsv-${id}@${project}.iam.gserviceaccount.com`;
const member = id => `serviceAccount:${email(id)}`;
const customRole = `projects/${project}/roles/tsvAuthUsers`;
const serviceAccount = id => `projects/${project}/serviceAccounts/${email(id)}`;
const command = process.argv[2] || 'inspect';
const apply = process.argv.includes('--apply');
const account = cliAuth.getGlobalDefaultAccount();
assert.ok(account?.tokens?.refresh_token, 'Run firebase login first');
const client = new OAuth2Client(cliApi.clientId(), cliApi.clientSecret());
// Refresh in memory instead of using the CLI's cached access token. The CLI's
// expires_at field is not the OAuth client's expiry_date field.
// Tokens are never logged, passed as shell arguments, or saved.
client.setCredentials({ refresh_token: account.tokens.refresh_token });

async function request(url, method = 'GET', data) {
  try {
    return (await client.request({ url, method, data })).data;
  } catch (error) {
    const safe = new Error(`${method} ${new URL(url).pathname}: ${error.response?.status || error.code || 'failed'} ${error.response?.data?.error?.message || ''}`);
    safe.status = error.response?.status;
    throw safe;
  }
}
const iam = 'https://iam.googleapis.com/v1/';
const resource = `https://cloudresourcemanager.googleapis.com/v1/projects/${project}`;
const authUrl = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
const appcheck = `https://firebaseappcheck.googleapis.com/v1/projects/${projectNumber}/services`;
async function getProjectPolicy() {
  return request(`${resource}:getIamPolicy`, 'POST', { options: { requestedPolicyVersion: 3 } });
}
function bind(policy, role, members, condition) {
  policy.bindings ||= [];
  let binding = policy.bindings.find(b => b.role === role && JSON.stringify(b.condition) === JSON.stringify(condition));
  if (!binding) {
    binding = { role, members: [], ...(condition ? { condition } : {}) };
    policy.bindings.push(binding);
  }
  for (const m of members) if (!binding.members.includes(m)) binding.members.push(m);
}
async function provision() {
  for (const id of ids) {
    try { await request(`${iam}${serviceAccount(id)}`); }
    catch (error) {
      if (error.status !== 404) throw error;
      await request(`${iam}projects/${project}/serviceAccounts`, 'POST', {
        accountId: `tsv-${id}`, serviceAccount: { displayName: `Tillery ${id} Functions runtime` },
      });
    }
  }
  const role = {
    title: 'Tillery account lifecycle', description: 'Read, update, and delete Auth users; no project configuration or user creation.',
    stage: 'GA', includedPermissions: ['firebaseauth.users.get', 'firebaseauth.users.update', 'firebaseauth.users.delete'],
  };
  try {
    const existing = await request(`${iam}${customRole}`);
    assert.deepEqual([...existing.includedPermissions].sort(), [...role.includedPermissions].sort(), 'Existing custom role needs manual review');
  } catch (error) {
    if (error.status !== 404) throw error;
    await request(`${iam}projects/${project}/roles`, 'POST', { roleId: 'tsvAuthUsers', role });
  }
  const policy = await getProjectPolicy();
  bind(policy, 'roles/datastore.user', ['data', 'identity', 'media', 'polls'].map(member));
  bind(policy, customRole, [member('identity')]);
  bind(policy, 'roles/firebaseauth.viewer', [member('appcheck')]);
  // Eventarc delivers the Firestore cleanup event as its explicit media identity.
  bind(policy, 'roles/eventarc.eventReceiver', [member('media')]);
  // Keep the CLI's default build identity, with narrowly scoped build access.
  bind(policy, 'roles/logging.logWriter', [`serviceAccount:${compute}`]);
  bind(policy, 'roles/storage.objectViewer', [`serviceAccount:${compute}`], {
    title: 'functions-build-sources',
    expression: `resource.type == 'storage.googleapis.com/Object' && (resource.name.startsWith('projects/_/buckets/gcf-v2-sources-${projectNumber}-') || resource.name.startsWith('projects/_/buckets/gcf-v2-uploads-${projectNumber}-') || resource.name.startsWith('projects/_/buckets/run-sources-${project}-'))`,
  });
  await request(`${resource}:setIamPolicy`, 'POST', { policy });
  const repository = `https://artifactregistry.googleapis.com/v1/projects/${project}/locations/${region}/repositories/gcf-artifacts`;
  const repoPolicy = await request(`${repository}:getIamPolicy`);
  bind(repoPolicy, 'roles/artifactregistry.writer', [`serviceAccount:${compute}`]);
  await request(`${repository}:setIamPolicy`, 'POST', { policy: repoPolicy });
  for (const name of ['cleanupEventImages', 'cleanupDocumentUploadOrphans']) {
    const runService = `https://run.googleapis.com/v2/projects/${project}/locations/${region}/services/${name.toLowerCase()}`;
    const runPolicy = await request(`${runService}:getIamPolicy`);
    bind(runPolicy, 'roles/run.invoker', [member('media')]);
    await request(`${runService}:setIamPolicy`, 'POST', { policy: runPolicy });
  }
  const bucketUrl = `https://storage.googleapis.com/storage/v1/b/${bucket}/iam`;
  const bucketPolicy = await request(bucketUrl);
  bind(bucketPolicy, 'roles/storage.objectAdmin', [member('identity'), member('media')]);
  await request(bucketUrl, 'PUT', bucketPolicy);
  const secretUrl = `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/POLL_VOTE_SALT`;
  const secretPolicy = await request(`${secretUrl}:getIamPolicy`);
  bind(secretPolicy, 'roles/secretmanager.secretAccessor', [member('polls')]);
  await request(`${secretUrl}:setIamPolicy`, 'POST', { policy: secretPolicy });
  const signerUrl = `${iam}${serviceAccount('appcheck')}`;
  const signerPolicy = await request(`${signerUrl}:getIamPolicy`, 'POST', {});
  bind(signerPolicy, 'roles/iam.serviceAccountTokenCreator', [member('appcheck')]);
  await request(`${signerUrl}:setIamPolicy`, 'POST', { policy: signerPolicy });
  console.log('Provisioned five runtime accounts, scoped runtime permissions, and default-account build permissions. Editor has not been removed yet.');
}
async function functionsInventory() {
  const result = await request(`https://cloudfunctions.googleapis.com/v2/projects/${project}/locations/${region}/functions?pageSize=1000`);
  assert.ok(!result.nextPageToken, 'Implement pagination before changing this larger project');
  return result.functions || [];
}
async function verifyFunctions() {
  const expected = require('../functions/lib/functions/src/index.js');
  const live = await functionsInventory();
  assert.equal(live.length, Object.keys(expected).length, 'Live/source function count differs');
  for (const [name, fn] of Object.entries(expected)) {
    const deployed = live.find(f => f.name.endsWith(`/${name}`));
    assert.ok(deployed, `${name} is not deployed`);
    assert.equal(deployed.state, 'ACTIVE', `${name} is not active`);
    const accountName = fn.__endpoint.serviceAccountEmail.replace(/@$/, `@${project}.iam.gserviceaccount.com`);
    assert.equal(deployed.serviceConfig.serviceAccountEmail, accountName, `${name} runtime identity differs`);
  }
  console.log(`Verified ${live.length} active Functions and their explicit runtime identities.`);
}
async function retireEditor() {
  await verifyFunctions();
  const live = await functionsInventory();
  for (const fn of live.filter(f => f.eventTrigger)) {
    assert.equal(fn.eventTrigger.serviceAccountEmail, email('media'), 'Review trigger delivery before retiring the default identity');
  }
  const jobs = await request(`https://cloudscheduler.googleapis.com/v1/projects/${project}/locations/${region}/jobs`);
  assert.ok(!jobs.nextPageToken, 'Review paginated scheduler inventory');
  assert.equal(jobs.jobs?.length, 1, 'Review changed scheduler inventory');
  assert.equal(jobs.jobs[0].httpTarget.oidcToken.serviceAccountEmail, email('media'), 'Scheduler identity has not migrated');
  for (const name of ['cleanupeventimages', 'cleanupdocumentuploadorphans']) {
    const runPolicy = await request(`https://run.googleapis.com/v2/projects/${project}/locations/${region}/services/${name}:getIamPolicy`);
    assert.ok(runPolicy.bindings?.some(b => b.role === 'roles/run.invoker' && b.members.includes(member('media'))), `${name} must accept the media identity`);
  }
  // Confirm the prerequisite build grants before removing this exact role/member.
  const policy = await getProjectPolicy();
  assert.ok(policy.bindings.some(b => b.role === 'roles/logging.logWriter' && b.members.includes(`serviceAccount:${compute}`)));
  assert.ok(policy.bindings.some(b => b.role === 'roles/storage.objectViewer' && b.condition?.title === 'functions-build-sources' && b.members.includes(`serviceAccount:${compute}`)));
  const repoPolicy = await request(`https://artifactregistry.googleapis.com/v1/projects/${project}/locations/${region}/repositories/gcf-artifacts:getIamPolicy`);
  assert.ok(repoPolicy.bindings?.some(b => b.role === 'roles/artifactregistry.writer' && b.members.includes(`serviceAccount:${compute}`)));
  const retiredRoles = ['roles/editor', 'roles/eventarc.eventReceiver', 'roles/run.invoker'];
  for (const binding of policy.bindings) {
    if (retiredRoles.includes(binding.role)) binding.members = binding.members.filter(m => m !== `serviceAccount:${compute}`);
  }
  policy.bindings = policy.bindings.filter(b => b.members.length);
  await request(`${resource}:setIamPolicy`, 'POST', { policy });
  const verified = await getProjectPolicy();
  assert.ok(!verified.bindings.some(b => retiredRoles.includes(b.role) && b.members.includes(`serviceAccount:${compute}`)));
  const secretUrl = `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/POLL_VOTE_SALT`;
  const secretPolicy = await request(`${secretUrl}:getIamPolicy`);
  assert.ok(secretPolicy.bindings?.some(b => b.role === 'roles/secretmanager.secretAccessor' && b.members.includes(member('polls'))));
  for (const binding of secretPolicy.bindings) {
    if (binding.role === 'roles/secretmanager.secretAccessor') binding.members = binding.members.filter(m => m !== `serviceAccount:${compute}`);
  }
  secretPolicy.bindings = secretPolicy.bindings.filter(b => b.members.length);
  await request(`${secretUrl}:setIamPolicy`, 'POST', { policy: secretPolicy });
  const verifiedSecret = await request(`${secretUrl}:getIamPolicy`);
  assert.ok(!verifiedSecret.bindings?.some(b => b.members.includes(`serviceAccount:${compute}`)));
  console.log('Removed Editor, obsolete event/invocation roles, and poll-secret access from the default Compute build account; verified dedicated cleanup delivery and poll access.');
}
async function password() {
  const minPasswordLength = 15;
  const maxPasswordLength = 25;
  const config = await request(authUrl);
  const existing = config.passwordPolicyConfig || {};
  const strength = existing.passwordPolicyVersions?.[0]?.customStrengthOptions || {};
  const passwordPolicyConfig = {
    passwordPolicyEnforcementState: 'ENFORCE',
    // Preserve existing sign-in behavior; enforce the new policy for new/changed passwords.
    forceUpgradeOnSignin: existing.forceUpgradeOnSignin || false,
    passwordPolicyVersions: [{ customStrengthOptions: { ...strength, minPasswordLength, maxPasswordLength } }],
  };
  const result = await request(`${authUrl}?updateMask=passwordPolicyConfig`, 'PATCH', { passwordPolicyConfig });
  assert.equal(result.passwordPolicyConfig.passwordPolicyEnforcementState, 'ENFORCE');
  const updatedStrength = result.passwordPolicyConfig.passwordPolicyVersions[0].customStrengthOptions;
  assert.equal(updatedStrength.minPasswordLength, minPasswordLength);
  assert.equal(updatedStrength.maxPasswordLength, maxPasswordLength);
  console.log(`Verified enforced server password length of ${minPasswordLength}-${maxPasswordLength} characters.`);
}
async function domains() {
  const channels = await request(`https://firebasehosting.googleapis.com/v1beta1/projects/${project}/sites/${project}/channels`);
  assert.ok(!channels.nextPageToken, 'Review paginated channel inventory');
  const active = new Set((channels.channels || []).map(c => new URL(c.url).hostname));
  const config = await request(authUrl);
  const obsolete = (config.authorizedDomains || []).filter(d => d.startsWith(`${project}--`) && d.endsWith('.web.app') && !active.has(d));
  const authorizedDomains = config.authorizedDomains.filter(d => !obsolete.includes(d));
  if (obsolete.length) await request(`${authUrl}?updateMask=authorizedDomains`, 'PATCH', { authorizedDomains });
  const url = `https://storage.googleapis.com/storage/v1/b/${bucket}`;
  const storageConfig = await request(`${url}?fields=cors`);
  const cors = (storageConfig.cors || []).map(c => ({ ...c, origin: c.origin.filter(o => !obsolete.includes(new URL(o).hostname)) }));
  await request(`${url}?fields=cors`, 'PATCH', { cors });
  console.log(`Removed ${obsolete.length} expired preview domains from Auth and Storage CORS.`);
}
async function enforceAppCheck() {
  assert.ok(process.argv.includes('--verified-browser'), 'First verify real browser attestation, desktop sign-in, and App Check metrics; then pass --verified-browser');
  for (const service of ['identitytoolkit.googleapis.com', 'firestore.googleapis.com', 'firebasestorage.googleapis.com']) {
    const name = `projects/${projectNumber}/services/${service}`;
    const result = await request(`${appcheck}/${service}?updateMask=enforcementMode`, 'PATCH', { name, enforcementMode: 'ENFORCED' });
    assert.equal(result.enforcementMode, 'ENFORCED');
    console.log(`${service}: ENFORCED`);
  }
}
async function inspectDelivery() {
  const live = await functionsInventory();
  const jobs = await request(`https://cloudscheduler.googleapis.com/v1/projects/${project}/locations/${region}/jobs`);
  assert.ok(!jobs.nextPageToken, 'Review paginated scheduler inventory');
  console.log(JSON.stringify({
    triggers: live.filter(f => f.eventTrigger).map(f => ({ function: f.name.split('/').pop(), account: f.eventTrigger.serviceAccountEmail, trigger: f.eventTrigger.trigger })),
    jobs: (jobs.jobs || []).map(j => ({ name: j.name.split('/').pop(), uri: j.httpTarget?.uri, account: j.httpTarget?.oidcToken?.serviceAccountEmail })),
    cleanupServicePolicies: await Promise.all(['cleanupeventimages', 'cleanupdocumentuploadorphans'].map(async name => ({
      name, policy: await request(`https://run.googleapis.com/v2/projects/${project}/locations/${region}/services/${name}:getIamPolicy`),
    }))),
    secretPolicy: await request(`https://secretmanager.googleapis.com/v1/projects/${project}/secrets/POLL_VOTE_SALT:getIamPolicy`),
  }, null, 2));
}
async function inspectAppCheck() {
  const { runtimeConfig } = require('../functions/lib/functions/src/generatedConfig.js');
  const config = await request(`https://firebaseappcheck.googleapis.com/v1/projects/${projectNumber}/apps/${runtimeConfig.desktopAppId}/recaptchaV3Config`);
  console.log(JSON.stringify({ tokenTtl: config.tokenTtl || 'default', minValidScore: config.minValidScore }, null, 2));
}
async function inspectDatabase() {
  const result = await request(`https://firebasedatabase.googleapis.com/v1beta/projects/${projectNumber}/locations/-/instances`);
  assert.ok(!result.nextPageToken, 'Review paginated Realtime Database inventory');
  const instances = [];
  for (const instance of result.instances || []) {
    const rules = await request(`${instance.databaseUrl}/.settings/rules.json`);
    instances.push({ name: instance.name, state: instance.state, rules });
  }
  console.log(JSON.stringify({ instances }, null, 2));
}
async function inspectResourcePolicies() {
  const services = {};
  for (const service of ['identitytoolkit.googleapis.com', 'firestore.googleapis.com', 'firebasestorage.googleapis.com']) {
    try {
      const result = await request(`${appcheck}/${service}/resourcePolicies?pageSize=100`);
      assert.ok(!result.nextPageToken, 'Review paginated resource-policy inventory');
      services[service] = result.resourcePolicies || [];
    } catch (error) {
      if (error.status !== 400) throw error;
      services[service] = error.message;
    }
  }
  console.log(JSON.stringify(services, null, 2));
}
async function inspectMetrics() {
  const monitoring = `https://monitoring.googleapis.com/v3/projects/${project}`;
  const descriptors = await request(`${monitoring}/metricDescriptors?${new URLSearchParams({ filter: 'metric.type = starts_with("firebaseappcheck.googleapis.com/")', pageSize: '1000' })}`);
  assert.ok(!descriptors.nextPageToken, 'Review paginated metric descriptor inventory');
  const endTime = new Date().toISOString();
  const startTime = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
  const summaries = [];
  for (const descriptor of descriptors.metricDescriptors || []) {
    const series = await request(`${monitoring}/timeSeries?${new URLSearchParams({
      filter: `metric.type = "${descriptor.type}"`, 'interval.startTime': startTime, 'interval.endTime': endTime, pageSize: '1000',
    })}`);
    assert.ok(!series.nextPageToken, 'Review paginated App Check traffic before enforcement');
    summaries.push({ metric: descriptor.type, traffic: (series.timeSeries || []).map(s => ({
      resource: s.resource, labels: s.metric.labels,
      count: (s.points || []).reduce((sum, point) => sum + Number(point.value.int64Value || point.value.doubleValue || 0), 0),
      latest: s.points?.[0]?.interval?.endTime,
    })) });
  }
  console.log(JSON.stringify({ startTime, endTime, summaries }, null, 2));
}
async function inspect() {
  const [live, config, services, policy] = await Promise.all([
    functionsInventory(), request(authUrl), request(appcheck), getProjectPolicy(),
  ]);
  console.log(JSON.stringify({
    project, functions: live.length,
    profileInitializer: live.some(f => f.name.endsWith('/initializeAccountProfile')),
    runtimeAccounts: [...new Set(live.map(f => f.serviceConfig.serviceAccountEmail))],
    computeRoles: policy.bindings.filter(b => b.members.includes(`serviceAccount:${compute}`)).map(b => ({ role: b.role, condition: b.condition?.title })),
    passwordPolicy: config.passwordPolicyConfig || 'default', authorizedDomains: config.authorizedDomains,
    appCheck: services.services?.map(s => ({ service: s.name.split('/').pop(), enforcement: s.enforcementMode })),
  }, null, 2));
}
const actions = { provision, password, domains, 'verify-functions': verifyFunctions, 'retire-editor': retireEditor, 'enforce-appcheck': enforceAppCheck, 'inspect-delivery': inspectDelivery, 'inspect-appcheck': inspectAppCheck, 'inspect-metrics': inspectMetrics, 'inspect-database': inspectDatabase, 'inspect-resource-policies': inspectResourcePolicies, inspect };
assert.ok(actions[command], `Unknown command: ${command}`);
if (!['inspect', 'inspect-delivery', 'inspect-appcheck', 'inspect-metrics', 'inspect-database', 'inspect-resource-policies', 'verify-functions'].includes(command) && !apply) {
  console.log(`Plan: ${command} for ${project}. Pass --apply to perform the reviewed change.`);
} else {
  try { await actions[command](); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
