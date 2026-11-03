import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ brevo: vi.fn(), get: vi.fn(), set: vi.fn(), create: vi.fn() }));
vi.mock('../../../functions/src/lib/firebaseAdmin', () => ({ db: {
  doc: (path: string) => ({ path, get: mocks.get }), collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}`, set: mocks.set }) }),
  runTransaction: (fn: (tx: unknown) => unknown) => fn({ get: mocks.get, set: mocks.set, create: mocks.create }),
} }));
vi.mock('../../../functions/src/lib/brevoCampaigns', async importOriginal => ({
  ...await importOriginal<typeof import('../../../functions/src/lib/brevoCampaigns')>(),
  brevo: mocks.brevo, newsletterEmulated: () => false,
}));
vi.mock('../../../functions/src/lib/environment', () => ({ projectId: 'demo-watershed', siteUrl: 'https://example.test' }));
import { blockDeletedBrevoContact, subscriberNewsletterHtml, syncNewsletterContact, tokenHash, validWebhookAuthorization } from '../../../functions/src/lib/newsletterDelivery';
beforeEach(() => { mocks.brevo.mockReset(); mocks.get.mockReset(); mocks.set.mockReset(); mocks.create.mockReset(); });
describe('Newsletter delivery safeguards', () => {
  it('requires the exact webhook bearer secret and rejects malformed hashes', () => {
    const token = 'b'.repeat(64), hash = tokenHash(token);
    expect(validWebhookAuthorization(`Bearer ${token}`, hash)).toBe(true);
    for (const header of [undefined, token, `Bearer ${'c'.repeat(64)}`, `Bearer ${token} `]) expect(validWebhookAuthorization(header, hash)).toBe(false);
    expect(validWebhookAuthorization(`Bearer ${token}`, 'x'.repeat(64))).toBe(false);
  });
  it('only inserts the server-owned unsubscribe template and escapes user templates', () => {
    const html = subscriberNewsletterHtml({ subject: '{{ contact.EMAIL }}', body: '<script>bad</script>' });
    expect(html).toContain('{{ contact.NEWSLETTER_UNSUBSCRIBE_URL }}');
    expect(html).not.toContain('{{ contact.EMAIL }}');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('TEST PREVIEW');
  });
  it('never overrides a provider block', async () => {
    mocks.brevo.mockResolvedValueOnce({ email: 'person@example.test', emailBlacklisted: true });
    mocks.get.mockResolvedValue({ exists: false });
    expect(await syncNewsletterContact('person@example.test', 2)).toBe(false);
    expect(mocks.brevo).toHaveBeenCalledTimes(1);
  });
  it('writes false tracking consent and verifies the provider retained it', async () => {
    const token = 'a'.repeat(64), email = 'person@example.test';
    const attributes = { _PIXEL_TRACKING_CONSENT: false, NEWSLETTER_UNSUBSCRIBE_URL: `https://example.test/newsletter/unsubscribe#${token}` };
    mocks.get.mockResolvedValue({ data: () => ({ token }) });
    mocks.brevo.mockResolvedValueOnce({ email, emailBlacklisted: false }).mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: 7, email, emailBlacklisted: false, attributes });
    expect(await syncNewsletterContact(email, 2)).toBe(true);
    expect(mocks.brevo).toHaveBeenNthCalledWith(2, 'contacts/person%40example.test', { listIds: [2], attributes }, 'PUT');
    expect(mocks.set).toHaveBeenCalledWith({ brevoContactId: 7 }, { merge: true });
  });
  it('propagates deleted-contact blocks using a provider ID without a retained email', async () => {
    mocks.get.mockResolvedValue({ data: () => undefined });
    mocks.brevo.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: 7, emailBlacklisted: true });
    await blockDeletedBrevoContact(7, 'csv-digest');
    expect(mocks.brevo).toHaveBeenNthCalledWith(1, 'contacts/7', { emailBlacklisted: true }, 'PUT');
    expect(mocks.brevo).toHaveBeenNthCalledWith(2, 'contacts/7');
    await expect(blockDeletedBrevoContact('../contacts', 'csv-digest')).rejects.toThrow('Invalid provider contact ID');
  });
  it('fails closed when the provider ignores the privacy attribute', async () => {
    mocks.get.mockResolvedValue({ data: () => ({ token: 'a'.repeat(64) }) });
    mocks.brevo.mockResolvedValueOnce({ email: 'person@example.test', emailBlacklisted: false }).mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ email: 'person@example.test', emailBlacklisted: false, attributes: {} });
    await expect(syncNewsletterContact('person@example.test', 2)).rejects.toThrow('no-tracking preference');
  });
});
