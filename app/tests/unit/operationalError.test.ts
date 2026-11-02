import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock('../../../functions/src/lib/firebaseAdmin', () => ({ db: { collection: () => ({ add: h.add }) } }));
import { observedOnCall, observedTask, reportOperationalError } from '../../../functions/src/lib/operationalError';
beforeEach(() => { h.add.mockReset().mockResolvedValue({ id: 'diagnostic' }); });
it('records original server cause and stage while preserving scheduled-job rejection', async () => {
  const error = new Error('Provider failed', { cause: new Error('timeout') });
  const run = observedTask('reconcileNewsletterContacts', 'functions/src/callables/newsletterLifecycle.ts', async () => {
    await reportOperationalError(error, 'newsletter.reconciliation', { stage: 'sync-provider-contact', body: 'private content' });
    throw new Error('Friendly failure', { cause: error });
  });
  await expect(run()).rejects.toThrow('Friendly failure');
  expect(h.add).toHaveBeenCalledTimes(1);
  const record = h.add.mock.calls[0][0];
  expect(record.diagnostics.operation).toBe('reconcileNewsletterContacts');
  expect(record.diagnostics.causes[0].message).toBe('timeout');
  expect(record.extra.stage).toBe('sync-provider-contact');
  expect(JSON.stringify(record)).not.toContain('private content');
});
it('captures unexpected callable errors even when Firebase will mask them as INTERNAL', async () => {
  const error = Object.assign(new Error('network failure'), { code: 'ETIMEDOUT' });
  const callable = observedOnCall('saveEvent', 'functions/src/callables/events.ts', {}, async () => { throw error; });
  await expect(callable.run({ data: { actorName: 'Impostor' }, auth: { uid: 'verified-user', token: { admin: true, name: 'Real Admin' } } } as any)).rejects.toBe(error);
  expect(h.add.mock.calls[0][0].actorUid).toBe('verified-user');
  expect(h.add.mock.calls[0][0]).toMatchObject({ actorName: 'Real Admin', actorIsAdmin: true });
  h.add.mockRejectedValue(new Error('Firestore unavailable'));
  await expect(callable.run({ data: {} } as any)).rejects.toBe(error);
});
