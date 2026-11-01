import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('firebase-functions/params', () => ({ defineSecret: () => ({ value: () => 'unit-test-not-a-real-key' }) }));
vi.mock('../../../functions/src/lib/environment', () => ({ projectId: 'demo-watershed' }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
async function load(emulator = false) {
  vi.stubEnv('WATERSHED_NEWSLETTERS_ENABLED', 'true');
  vi.stubEnv('FUNCTIONS_EMULATOR', String(emulator));
  return import('../../../functions/src/lib/brevoCampaigns');
}
describe('Brevo campaign adapter', () => {
  it('validates bounded plain text and escapes HTML and template syntax', async () => {
    const { newsletterContent, newsletterHtml } = await load();
    expect(() => newsletterContent({ subject: 'bad\nheader', body: 'text' })).toThrow();
    expect(() => newsletterContent({ subject: 'ok', body: 'x'.repeat(20001) })).toThrow();
    expect(() => newsletterContent({ subject: '', body: 'text' })).toThrow();
    const html = newsletterHtml(newsletterContent({ subject: '<test>', body: '<script>"&</script>\n{{ contact.EMAIL }}' }));
    expect(html).not.toContain('<script>'); expect(html).not.toContain('{{');
    expect(html).toContain('&lt;script&gt;'); expect(html).toContain('<br>');
  });
  it('never accesses Brevo in emulators, even if a key is configured', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const api = await load(true);
    await api.checkNewsletterSender();
    const id = await api.createNewsletterTest({ subject: 'test', body: 'body' }, 'id');
    await api.sendNewsletterTestCampaign(id, 'admin@example.test');
    await api.sendEventReminderTest('admin@example.test', 'Reminder', 'Details', 'reminder-id');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('creates recipient-free drafts and tests only the explicit address', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: 15 }), { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const api = await load();
    await api.createNewsletterTest({ subject: 'test', body: 'body' }, 'request-id');
    const payload = JSON.parse(fetch.mock.calls[0][1].body);
    expect(payload.recipients).toBeUndefined(); expect(payload.scheduledAt).toBeUndefined();
    await api.sendNewsletterTestCampaign(15, 'admin@example.test');
    expect(fetch.mock.calls[1][0]).toBe('https://api.brevo.com/v3/emailCampaigns/15/sendTest');
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ emailTo: ['admin@example.test'] });
    expect(fetch.mock.calls[1][1].redirect).toBe('error');
  });
  it('rejects empty recipients before any network call', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const api = await load();
    await expect(api.sendNewsletterTestCampaign(15, '')).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('sends reminders through the transactional API with one recipient and an idempotency key', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messageId: 'test-message' }), { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const api = await load();
    expect(await api.sendEventReminderTest('admin@example.test', 'Cleanup', 'Details', 'unique-reminder')).toBe('test-message');
    expect(fetch.mock.calls[0][0]).toBe('https://api.brevo.com/v3/smtp/email');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ to: [{ email: 'admin@example.test' }], subject: '[TEST] Cleanup', textContent: 'Details', headers: { IdempotencyKey: 'unique-reminder' } });
  });
  it('does not retry ambiguous failures or expose provider error bodies', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('sensitive'))
      .mockResolvedValueOnce(new Response('sensitive key or account info', { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    const api = await load();
    await expect(api.sendNewsletterTestCampaign(15, 'admin@example.test')).rejects.toMatchObject({ definite: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(api.sendNewsletterTestCampaign(15, 'admin@example.test')).rejects.toMatchObject({ definite: true, message: 'Brevo rejected access. Check the API key permissions and authorized-IP settings.' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
