import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

// Operator-run, never part of a build. Secrets stay in memory, not logs/files.
// No campaign creation or sending. Existing opt-outs are never reversed.
const require = createRequire(import.meta.url);
const { OAuth2Client } = require('google-auth-library');
const auth = require('firebase-tools/lib/auth.js'), api = require('firebase-tools/lib/api.js');
const project = 'tillerystreettrail';
assert.equal(process.env.FIREBASE_PROJECT_ID, project, 'Set the production project explicitly.');
const apply = process.argv.includes('--apply');
const client = new OAuth2Client(api.clientId(), api.clientSecret());
client.setCredentials({ refresh_token: auth.getGlobalDefaultAccount().tokens.refresh_token });
async function google(url, method = 'GET', data) {
  try { return (await client.request({ url, method, data, retry: false })).data; }
  catch (error) { throw new Error(`Google ${method} ${new URL(url).pathname}: ${error.response?.status || error.code || 'failed'}`); }
}
const secretUrl = `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/BREVO_API_KEY`;
const secret = await google(`${secretUrl}/versions/latest:access`);
const key = Buffer.from(secret.payload.data, 'base64').toString('utf8').trim();
async function brevo(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`https://api.brevo.com/v3/${path}`, { method,
    headers: { 'api-key': key, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(15000) });
  const value = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    if (path === 'webhooks?type=marketing' && response.status === 400 && value.code === 'document_not_found') return { webhooks: [] };
    const message = String(value.message || '').replaceAll(key, '[REDACTED]').replace(/[a-f0-9]{64}/g, '[REDACTED]').slice(0, 200);
    throw new Error(`Brevo ${method} ${path.split('?')[0]}: ${response.status} ${value.code || ''} ${message}`);
  }
  return value;
}
const hash = value => createHash('sha256').update(value).digest('hex');
const db = getFirestore(initializeApp({ projectId: project, credential: applicationDefault() }));
const settings = db.doc('systemState/newsletterDelivery');
const contacts = await db.collection('mailingList').limit(201).get();
assert.ok(contacts.size <= 200, 'Review the contact migration before expanding beyond 200 records.');
const senders = await brevo('senders');
assert.ok(senders.senders?.some(sender => sender.email === 'no-reply@tillerystreetvolunteers.org' && sender.active), 'Newsletter sender must be active.');
const attributes = await brevo('contacts/attributes');
const tracking = attributes.attributes?.find(attribute => attribute.name === '_PIXEL_TRACKING_CONSENT');
assert.ok(tracking, 'Enable per-contact pixel tracking consent in Brevo first.');
const hooks = await brevo('webhooks?type=marketing');
console.log(JSON.stringify({ project, contacts: contacts.size, senderActive: true, trackingConsentAttributePresent: true, webhookReadAllowed: true, apply }));
if (process.argv.includes('--verify-live')) {
  const current = (await settings.get()).data();
  assert.ok(current?.trackingDisabledVerified && current?.alertPolicy && current?.webhookId && current?.listId, 'Preparation must be complete.');
  const hook = hooks.webhooks?.find(item => item.id === current.webhookId);
  assert.equal(hook?.url, `https://us-central1-${project}.cloudfunctions.net/brevoNewsletterWebhook`);
  for (const event of ['unsubscribed', 'spam', 'hardBounce', 'softBounce']) assert.ok(hook.events.includes(event));
  assert.ok(!hook.events.some(event => /open|click/i.test(event)), 'Analytics webhook events are prohibited.');
  for (const [name, method, body, expected] of [
    ['unsubscribeNewsletter', 'GET', undefined, 405],
    ['unsubscribeNewsletter', 'POST', { token: 'invalid-release-probe' }, 400],
    ['brevoNewsletterWebhook', 'POST', { event: 'delivered', email: 'release-probe@example.invalid' }, 401],
  ]) {
    const response = await fetch(`https://us-central1-${project}.cloudfunctions.net/${name}`, {
      method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20000), redirect: 'error',
    });
    assert.equal(response.status, expected, `${name} live security boundary`);
    await response.body?.cancel();
  }
  const page = await fetch('https://tillerystreetvolunteers.org/newsletter/unsubscribe', { signal: AbortSignal.timeout(20000) });
  assert.equal(page.status, 200);
  await page.body?.cancel();
  assert.ok(Date.now() - Date.parse(current.lastReconciledAt) < 3600000, 'Successful reconciliation must be less than one hour old.');
  const list = await brevo(`contacts/lists/${current.listId}/contacts?limit=500`);
  const members = list.contacts || [];
  assert.ok(members.length > 0 && members.length === list.count, 'Review the initial provider audience.');
  for (const contact of members) {
    assert.equal(contact.attributes?._PIXEL_TRACKING_CONSENT, false, 'Every synced contact must refuse tracking.');
    assert.ok(/^https:\/\/tillerystreetvolunteers\.org\/newsletter\/unsubscribe#[a-f0-9]{64}$/.test(contact.attributes?.NEWSLETTER_UNSUBSCRIBE_URL || ''), 'Invalid unsubscribe URL; token intentionally omitted from diagnostics.');
  }
  const alert = await google(`https://monitoring.googleapis.com/v3/${current.alertPolicy}`);
  assert.equal(alert.enabled, true); assert.ok(alert.notificationChannels?.length);
  if (process.argv.includes('--enable')) await settings.set({ enabled: true, enabledAt: FieldValue.serverTimestamp() }, { merge: true });
  console.log(JSON.stringify({ liveChecksPassed: true, syncedContacts: members.length, sendingEnabled: process.argv.includes('--enable') || current.enabled === true }));
  process.exit(0);
}
if (!apply) process.exit(0);
assert.ok(process.argv.includes('--confirm-no-tracking'), 'Operator must verify tracking consent enabled and unknown consent set to No.');

const policy = await google(`${secretUrl}:getIamPolicy`);
policy.bindings ||= [];
let binding = policy.bindings.find(item => item.role === 'roles/secretmanager.secretAccessor' && !item.condition);
if (!binding) { binding = { role: 'roles/secretmanager.secretAccessor', members: [] }; policy.bindings.push(binding); }
const member = `serviceAccount:tsv-notify@${project}.iam.gserviceaccount.com`;
if (!binding.members.includes(member)) {
  binding.members.push(member);
  await google(`${secretUrl}:setIamPolicy`, 'POST', { policy });
}

let state = (await settings.get()).data() || {};
if (!state.folderId) {
  const folders = await brevo('contacts/folders?limit=50');
  let folder = folders.folders?.find(item => item.name === 'Tillery website production');
  folder ||= await brevo('contacts/folders', { name: 'Tillery website production' });
  assert.ok(Number.isSafeInteger(folder.id));
  await settings.set({ folderId: folder.id, enabled: false }, { merge: true });
  state.folderId = folder.id;
}
if (!state.listId) {
  const lists = await brevo(`contacts/folders/${state.folderId}/lists?limit=50`);
  let list = lists.lists?.find(item => item.name === 'Website newsletter subscribers');
  list ||= await brevo('contacts/lists', { folderId: state.folderId, name: 'Website newsletter subscribers' });
  assert.ok(Number.isSafeInteger(list.id));
  await settings.set({ listId: list.id, enabled: false }, { merge: true });
  state.listId = list.id;
}
if (!attributes.attributes?.some(attribute => attribute.name === 'NEWSLETTER_UNSUBSCRIBE_URL')) {
  await brevo('contacts/attributes/normal/NEWSLETTER_UNSUBSCRIBE_URL', { type: 'text' });
}
const webhookUrl = `https://us-central1-${project}.cloudfunctions.net/brevoNewsletterWebhook`;
const existingHook = hooks.webhooks?.find(hook => hook.url === webhookUrl);
if (!existingHook || !state.webhookTokenHash || existingHook.id !== state.webhookId) {
  const token = randomBytes(32).toString('hex');
  // Save hash before registration. An interruption fails closed; rerun rotates.
  await settings.set({ webhookTokenHash: hash(token), enabled: false }, { merge: true });
  const payload = { url: webhookUrl, type: 'marketing', description: 'Tillery production newsletter suppression',
    events: ['unsubscribed', 'spam', 'hardBounce', 'softBounce'], batched: false,
    headers: [{ key: 'Authorization', value: `Bearer ${token}` }] };
  const hook = existingHook
    ? (await brevo(`webhooks/${existingHook.id}`, payload, 'PUT'), existingHook)
    : await brevo('webhooks', payload);
  await settings.set({ webhookId: hook.id }, { merge: true });
}

let approved = 0, preserved = 0;
if (process.argv.includes('--approve-existing')) for (const doc of contacts.docs) {
  await db.runTransaction(async tx => {
    const current = await tx.get(doc.ref), data = current.data();
    const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { preserved++; return; }
    const suppression = await tx.get(db.doc(`mailingSuppressions/csv-${hash(email)}`));
    if (suppression.exists || data.archivedAt || data.unsubscribedAt || data.deletedAt || data.newsletterUnsubscribedAt
      || data.preferences?.newsletters === false || (data.status && !['subscribed', 'pending-confirmation'].includes(data.status))) { preserved++; return; }
    tx.update(doc.ref, { status: 'subscribed', 'preferences.newsletters': true,
      consentMethod: 'single-opt-in', consentRecordedAt: data.consentRecordedAt || FieldValue.serverTimestamp(),
      consentSource: data.consentSource || 'Website signup; owner attested existing list consent on 2026-11-01',
      ownerConsentAttestedAt: FieldValue.serverTimestamp(), mailboxConfirmationRequired: false });
    approved++;
  });
}

const monitoring = `https://monitoring.googleapis.com/v3/projects/${project}`;
const channels = await google(`${monitoring}/notificationChannels`);
let channel = channels.notificationChannels?.find(item => item.type === 'email' && item.labels?.email_address === 'm.johnsonatx@gmail.com' && item.enabled !== false);
channel ||= await google(`${monitoring}/notificationChannels`, 'POST', { type: 'email', displayName: 'Tillery newsletter operations', labels: { email_address: 'm.johnsonatx@gmail.com' }, enabled: true });
const policies = await google(`${monitoring}/alertPolicies`);
const displayName = 'Tillery newsletter delivery failures';
const alert = policies.alertPolicies?.find(item => item.displayName === displayName);
const alertPayload = { displayName, enabled: true, combiner: 'OR', notificationChannels: [channel.name],
  conditions: [{ displayName: 'Newsletter failure marker', conditionMatchedLog: { filter: `resource.type="cloud_run_revision" AND resource.labels.project_id="${project}" AND jsonPayload.newsletterDeliveryFailure=true` } }],
  alertStrategy: { notificationRateLimit: { period: '900s' }, autoClose: '86400s' },
  documentation: { mimeType: 'text/markdown', content: 'Newsletter webhook, reconciliation, or send failure. Review Functions logs and Brevo. Never resend a pending or unknown campaign without checking provider activity. Pause systemState/newsletterDelivery.enabled if needed.' } };
const alertResult = alert
  ? await google(`https://monitoring.googleapis.com/v3/${alert.name}`, 'PATCH', { ...alertPayload, name: alert.name })
  : await google(`${monitoring}/alertPolicies`, 'POST', alertPayload);
await settings.set({ enabled: false, trackingDisabledVerified: true,
  trackingVerification: 'Owner confirmed per-contact tracking enabled, unknown consent No; API attribute verified; all synced contacts explicitly false.',
  trackingVerifiedAt: FieldValue.serverTimestamp(), alertEmail: 'm.johnsonatx@gmail.com', alertPolicy: alertResult.name,
  preparedAt: FieldValue.serverTimestamp() }, { merge: true });
console.log(JSON.stringify({ prepared: true, folderId: state.folderId, listId: state.listId, approved, preserved, alertsConfigured: true, sendingEnabled: false }));
