import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

const mocks = vi.hoisted(() => ({ records: new Map<string, any>(), brevo: vi.fn(), emulated: false }));
vi.mock('../../../functions/src/lib/firebaseAdmin', () => {
  const snapshot = (ref: { path: string }) => {
    const value = mocks.records.get(ref.path);
    return { ref, exists: value !== undefined, data: () => value === undefined ? undefined : structuredClone(value) };
  };
  const doc = (path: string) => ({ path, get: async () => snapshot({ path }) });
  const update = (ref: { path: string }, patch: any) => {
    const data = structuredClone(mocks.records.get(ref.path) || {});
    for (const [key, value] of Object.entries(patch)) {
      const pieces = key.split('.');
      let target = data;
      for (const part of pieces.slice(0, -1)) target = target[part] ||= {};
      target[pieces.at(-1)!] = value;
    }
    mocks.records.set(ref.path, data);
  };
  const tx = { get: async (ref: { path: string }) => snapshot(ref),
    getAll: async (...refs: { path: string }[]) => refs.map(snapshot), update,
    set: (ref: { path: string }, data: any) => mocks.records.set(ref.path, { ...mocks.records.get(ref.path), ...data }),
  };
  return { db: { doc, collection: (name: string) => ({ doc: (id: string) => doc(`${name}/${id}`) }),
    getAll: tx.getAll, runTransaction: (fn: (transaction: typeof tx) => unknown) => fn(tx) } };
});
vi.mock('../../../functions/src/lib/operationalError', () => ({ reportOperationalError: vi.fn() }));
vi.mock('../../../functions/src/lib/brevoCampaigns', async original => ({
  ...await original<typeof import('../../../functions/src/lib/brevoCampaigns')>(),
  brevo: mocks.brevo, newsletterConfigured: () => true, newsletterEmulated: () => mocks.emulated,
}));
vi.mock('../../../functions/src/lib/environment', () => ({ projectId: 'demo-watershed', siteUrl: 'https://example.test' }));
import { authorizeNewsletterDispatch, blockBrevoNewsletterAddress, newsletterDeliveryReady, prepareNewsletterDispatch, suppressNewsletterAddress, unsubscribeWithToken } from '../../../functions/src/lib/newsletterDelivery';
import { newsletterRetentionAction } from '../../../functions/src/lib/newsletterRetention';

const email = 'subscriber@example.test';
const digest = `csv-${createHash('sha256').update(email).digest('hex')}`;
const settings = 'systemState/newsletterDelivery';
beforeEach(() => {
  mocks.records.clear(); mocks.brevo.mockReset(); mocks.emulated = false;
  mocks.records.set(settings, { enabled: true, trackingDisabledVerified: true, folderId: 1, listId: 2, webhookTokenHash: 'a'.repeat(64) });
  mocks.records.set(`mailingAddressIndex/${digest}`, { contactIds: ['contact'] });
  mocks.records.set('mailingList/contact', { email, status: 'subscribed', mailboxConfirmationRequired: false, consentSource: 'single-opt-in', preferences: { newsletters: true } });
});
describe('Newsletter security boundaries', () => {
  it('fails closed while paused, suppression sync is unresolved, or its state is invalid', async () => {
    expect(await newsletterDeliveryReady()).toBe(true);
    for (const patch of [{ enabled: false }, { pendingSuppressionCount: 1 }, { pendingSuppressionCount: -1 }, { pendingSuppressionCount: '0' }]) {
      const original = mocks.records.get(settings);
      mocks.records.set(settings, { ...original, ...patch });
      expect(await newsletterDeliveryReady()).toBe(false);
      mocks.records.set(settings, original);
    }
  });
  it('persists an opt-out and blocks delivery through provider failure and repeated opt-outs', async () => {
    const token = 'b'.repeat(64);
    mocks.records.set(`newsletterUnsubscribeTokens/${createHash('sha256').update(token).digest('hex')}`, { email });
    mocks.brevo.mockRejectedValue(new Error('Provider unavailable'));
    await unsubscribeWithToken(token);
    await unsubscribeWithToken(token);
    expect(mocks.records.get(`mailingSuppressions/${digest}`)).toMatchObject({ providerSyncPending: true });
    expect(mocks.records.get(settings)).toMatchObject({ pendingSuppressionCount: 1 });
    expect(mocks.records.get('mailingList/contact').preferences.newsletters).toBe(false);
    expect(await newsletterDeliveryReady()).toBe(false);
  });
  it('requires suppression readback and cannot clear a newer concurrent opt-out', async () => {
    await suppressNewsletterAddress(email, 'unsubscribed');
    mocks.brevo.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ email, emailBlacklisted: false });
    await expect(blockBrevoNewsletterAddress(email)).rejects.toThrow('not verified');
    expect(await newsletterDeliveryReady()).toBe(false);
    mocks.brevo.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => {
      await suppressNewsletterAddress(email, 'unsubscribed');
      return { email, emailBlacklisted: true };
    });
    await blockBrevoNewsletterAddress(email);
    expect(mocks.records.get(settings).pendingSuppressionCount).toBe(1);
    mocks.brevo.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ email, emailBlacklisted: true });
    mocks.records.get(settings).enabled = false;
    await blockBrevoNewsletterAddress(email);
    expect(mocks.records.get(settings).pendingSuppressionCount).toBe(0);
    expect(await newsletterDeliveryReady()).toBe(false); // Reconciliation never lifts the owner hold.
  });
  it('rejects a prepared dispatch after an opt-out even when provider synchronization succeeds', async () => {
    mocks.emulated = true;
    mocks.records.set('newsletterSendAttempts/request', { status: 'pending' });
    const prepared = await prepareNewsletterDispatch('request', 1, [email]);
    expect(prepared.count).toBe(1);
    await suppressNewsletterAddress(email, 'unsubscribed');
    await blockBrevoNewsletterAddress(email);
    expect(await newsletterDeliveryReady()).toBe(true);
    await expect(authorizeNewsletterDispatch('request', prepared.generation)).rejects.toThrow('consent changed');
    expect(mocks.records.get('newsletterSendAttempts/request').dispatchStartedAt).toBeUndefined();
  });
  it('serializes dispatch preparation and rejects expired or paused leases', async () => {
    mocks.emulated = true;
    mocks.records.set('newsletterSendAttempts/first', { status: 'pending' });
    const prepared = await prepareNewsletterDispatch('first', 1, [email]);
    await expect(prepareNewsletterDispatch('second', 1, [email])).rejects.toThrow('another dispatch');
    mocks.records.get(settings).dispatchLease.expiresAt = 0;
    await expect(authorizeNewsletterDispatch('first', prepared.generation)).rejects.toThrow('No send was submitted');
  });
  it('authorizes a dispatch only while its lease, consent generation and readiness remain current', async () => {
    mocks.emulated = true;
    mocks.records.set('newsletterSendAttempts/first', { status: 'pending' });
    const prepared = await prepareNewsletterDispatch('first', 1, [email]);
    await authorizeNewsletterDispatch('first', prepared.generation);
    expect(mocks.records.get(settings).dispatchLease.stage).toBe('dispatching');
    expect(mocks.records.get('newsletterSendAttempts/first').dispatchStartedAt).toEqual(expect.any(String));
  });
  it('expires completed content while preserving evidence for unknown provider outcomes', () => {
    const now = Date.parse('2026-11-02T12:00:00Z');
    const data = { at: new Date(now - 100 * 86400000).toISOString(), status: 'accepted' };
    expect(newsletterRetentionAction('tests', data, now)).toBe('delete-test');
    expect(newsletterRetentionAction('newsletters', data, now)).toBe('redact-content');
    expect(newsletterRetentionAction('newsletters', { ...data, at: '2024-01-01' }, now)).toBe('redact-identity');
    for (const status of ['pending', 'unknown']) expect(newsletterRetentionAction('tests', { ...data, status }, now)).toBe('retain');
  });
});
