import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const requireBackend = createRequire(path.join(root, 'functions/package.json'));
let backend: typeof import('../../../functions/src/lib/firebaseAdmin');
let scheduling: typeof import('../../../functions/src/lib/emailSchedules');
let api: typeof import('../../../functions/src/lib/brevoCampaigns');
let originalSend: typeof api.sendNewsletterTestCampaign;
let sends = 0;
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'demo-watershed';
  process.env.GOOGLE_CLOUD_PROJECT = 'demo-watershed';
  process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${process.env.E2E_FIRESTORE_PORT || 8080}`;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${process.env.E2E_AUTH_PORT || 9099}`;
  process.env.FUNCTIONS_EMULATOR = 'true';
  const compiled = path.join(root, 'functions/lib/functions/src');
  backend = requireBackend(path.join(compiled, 'lib/firebaseAdmin.js'));
  scheduling = requireBackend(path.join(compiled, 'lib/emailSchedules.js'));
  api = requireBackend(path.join(compiled, 'lib/brevoCampaigns.js'));
  originalSend = api.sendNewsletterTestCampaign;
});
test.beforeEach(async () => {
  expect((await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-watershed/databases/(default)/documents`, { method: 'DELETE' })).ok).toBe(true);
  await backend.db.doc('users/admin').set({ role: 'admin', email: 'admin@example.test' });
  await backend.db.doc('systemState/newsletterDelivery').set({ enabled: true, trackingDisabledVerified: true, folderId: 1, listId: 2, webhookTokenHash: 'a'.repeat(64) });
  await backend.adminAuth.deleteUser('admin').catch(error => { if (error.code !== 'auth/user-not-found') throw error; });
  await backend.adminAuth.createUser({ uid: 'admin', email: 'admin@example.test', emailVerified: true });
  await backend.adminAuth.setCustomUserClaims('admin', { admin: true });
  sends = 0;
  api.sendNewsletterTestCampaign = async () => { sends++; };
});
test.afterAll(() => { api.sendNewsletterTestCampaign = originalSend; });
async function seed(overrides: Record<string, unknown> = {}) {
  const ref = backend.db.doc('emailSchedules/race');
  const due = new Date(Date.now() - 1000).toISOString();
  await ref.set({ kind: 'newsletter-test', ownerUid: 'admin', to: 'admin@example.test', status: 'scheduled', subject: 'Cleanup', body: 'Details', dueAt: due, scheduledFor: due, revision: 1, ...overrides });
  return ref;
}
test('email scheduling claims overlapping workers once and never replays completed sends', async () => {
  const ref = await seed();
  const enteredSend = deferred();
  const releaseSend = deferred();
  api.sendNewsletterTestCampaign = async () => {
    sends++;
    enteredSend.resolve();
    await releaseSend.promise;
  };
  const first = scheduling.processEmailSchedule(ref);
  try {
    await enteredSend.promise;
    expect((await ref.get()).data()?.status).toBe('dispatching');
    await scheduling.processEmailSchedule(ref);
    expect(sends).toBe(1);
  } finally {
    releaseSend.resolve();
    await first;
  }
  await scheduling.processEmailSchedule(ref);
  expect(sends).toBe(1);
  expect((await ref.get()).data()).toMatchObject({ status: 'simulated' });
});
test('email scheduling preserves uncertain outcomes without automatic retry', async () => {
  api.sendNewsletterTestCampaign = async () => { sends++; throw new api.BrevoFailure(false, 'Unknown'); };
  const ref = await seed();
  await scheduling.processEmailSchedule(ref); await scheduling.processEmailSchedule(ref);
  expect(sends).toBe(1);
  expect((await ref.get()).data()).toMatchObject({ status: 'unknown' });
});
test('scheduled newsletter tests honor the global delivery hold', async () => {
  await backend.db.doc('systemState/newsletterDelivery').update({ enabled: false });
  const ref = await seed();
  await scheduling.processEmailSchedule(ref);
  expect(sends).toBe(0);
  expect((await ref.get()).data()?.status).toBe('failed');
});
test('email scheduling skips stale work and revoked recipients', async () => {
  const ref = await seed({ dueAt: new Date(Date.now() - 3600000).toISOString() });
  await scheduling.processEmailSchedule(ref);
  expect((await ref.get()).data()?.status).toBe('missed');
  await seed();
  await backend.adminAuth.setCustomUserClaims('admin', { admin: false });
  await scheduling.processEmailSchedule(ref);
  expect((await ref.get()).data()?.status).toBe('cancelled');
  expect(sends).toBe(0);
});
test('email scheduling never sends to permanently removed mailing addresses', async () => {
  const ref = await seed();
  const id = `csv-${createHash('sha256').update('admin@example.test').digest('hex')}`;
  await backend.db.doc(`mailingSuppressions/${id}`).set({ reason: 'admin-deletion' });
  await scheduling.processEmailSchedule(ref);
  expect((await ref.get()).data()?.status).toBe('cancelled');
  expect(sends).toBe(0);
});
test('email scheduling honors current Auth admin claims instead of a stale profile role', async () => {
  const ref = await seed();
  await backend.db.doc('users/admin').update({ role: 'user' });
  await scheduling.processEmailSchedule(ref);
  expect((await ref.get()).data()?.status).toBe('simulated');
  expect(sends).toBe(1);
});
test('email scheduling rejects disabled, unverified, changed and deleted Auth recipients', async () => {
  for (const update of [{ disabled: true }, { disabled: false, emailVerified: false }, { emailVerified: true, email: 'changed@example.test' }]) {
    const ref = await seed();
    await backend.adminAuth.updateUser('admin', update);
    await scheduling.processEmailSchedule(ref);
    expect((await ref.get()).data()?.status).toBe('cancelled');
  }
  await backend.adminAuth.deleteUser('admin');
  const ref = await seed();
  await scheduling.processEmailSchedule(ref);
  expect((await ref.get()).data()?.status).toBe('cancelled');
  expect(sends).toBe(0);
});
test('email scheduling preserves pending jobs on Auth lookup failure and never revives cancelled jobs', async () => {
  const ref = await seed();
  const original = backend.adminAuth.getUser;
  backend.adminAuth.getUser = async () => { throw Object.assign(new Error('Auth lookup unavailable'), { code: 'auth/internal-error' }); };
  try { await expect(scheduling.processEmailSchedule(ref)).rejects.toThrow('Auth lookup unavailable'); }
  finally { backend.adminAuth.getUser = original; }
  expect((await ref.get()).data()?.status).toBe('scheduled');
  await ref.update({ status: 'cancelled' });
  await scheduling.processEmailSchedule(ref);
  expect((await ref.get()).data()?.status).toBe('cancelled');
  expect(sends).toBe(0);
});
test('email reminder follows event moves and cancels when the RSVP disappears', async () => {
  const ref = await seed({ kind: 'event-reminder', eventId: 'move', rsvpId: 'rsvp' });
  await backend.db.doc('events/move').set({ title: 'Cleanup', date: '2090-07-10' });
  await backend.db.doc('rsvps/rsvp').set({ eventId: 'move', userId: 'admin', emailReminder: true });
  await scheduling.refreshEventSchedule(ref);
  expect((await ref.get()).data()?.scheduledFor).toBe('2090-07-09T14:00:00.000Z');
  await backend.db.doc('rsvps/rsvp').delete();
  await scheduling.refreshEventSchedule(ref);
  expect((await ref.get()).data()?.status).toBe('cancelled');
  expect(sends).toBe(0);
});
