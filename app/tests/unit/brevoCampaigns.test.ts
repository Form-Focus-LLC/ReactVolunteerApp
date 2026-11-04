import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../../functions/src/lib/environment', () => ({ projectId: 'demo-watershed' }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
async function load(emulator = false) {
  // CI installs a second, standalone firebase-functions copy under functions/.
  // Its SecretParam reads the runtime env; a package-name mock from app/ only
  // replaces the root copy. Use an explicit disposable value with mocked fetch.
  vi.stubEnv('BREVO_API_KEY', 'unit-test-not-a-real-key');
  vi.stubEnv('WATERSHED_NEWSLETTERS_ENABLED', 'true');
  vi.stubEnv('FUNCTIONS_EMULATOR', String(emulator));
  return import('../../../functions/src/lib/brevoCampaigns');
}
describe('Brevo campaign adapter', () => {
  it('generates formatted campaign HTML from the validated document, not a forged plain-body fallback', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 8 }), { status: 201 }));
    vi.stubGlobal('fetch', fetch); const api = await load();
    const content = api.newsletterContent({ subject: 'Cleanup', body: '<script>ignored</script>', richDoc: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Bring gloves', marks: [{ type: 'underline' }] }] },
      { type: 'image', attrs: { src: 'https://tillerystreetvolunteers.org/newsletter/cleanup.jpg', alt: 'Our cleanup team' } },
    ] } });
    expect(content.body).toContain('Bring gloves'); expect(content.body).not.toContain('script');
    await api.createNewsletterTest(content, 'formatted');
    const payload = JSON.parse(fetch.mock.calls[0][1].body);
    expect(payload.htmlContent).toContain('<u>Bring gloves</u>');
    expect(payload.htmlContent).toContain('alt="Our cleanup team"');
    expect(payload.replyTo).toBe('tilleryvolunteeradmin@gmail.com');
    expect(payload.recipients).toBeUndefined();
  });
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
  it('filters transactional reports by both recipient and exact backend message ID', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ events: [
      { email: 'admin@example.test', messageId: 'ours', event: 'delivered', date: '2026-10-31T12:00:00Z' },
      { email: 'admin@example.test', messageId: 'ours', event: 'opened', date: '2026-10-31T12:00:00Z' },
      { email: 'admin@example.test', messageId: 'ours', event: 'click', date: '2026-10-31T12:00:00Z' },
      { email: 'other@example.test', messageId: 'ours', event: 'opened', date: '2026-10-31T12:00:00Z' },
      { email: 'admin@example.test', messageId: 'other-project', event: 'opened', date: '2026-10-31T12:00:00Z' },
    ] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch); const api = await load();
    expect(await api.readRecipientEvents('admin@example.test', 'ours')).toEqual({ events: [{ status: 'delivered', at: '2026-10-31T12:00:00.000Z' }], limited: false });
    expect(fetch.mock.calls[0][1].method).toBe('GET');
    expect(fetch.mock.calls[0][0]).toContain('messageId=ours');
  });
  it('only returns campaign events for the known local campaign and never reports missing contacts as delivered', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ email: 'admin@example.test', statistics: { delivered: [
      { campaignId: 5, eventTime: '2026-10-31T12:00:00Z', ip: 'private' }, { campaignId: 99, eventTime: '2026-10-31T12:00:00Z' },
    ] } }), { status: 200 })).mockResolvedValueOnce(new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetch); const api = await load();
    expect((await api.readRecipientEvents('admin@example.test', undefined, 5)).events).toEqual([{ status: 'delivered', at: '2026-10-31T12:00:00.000Z' }]);
    expect((await api.readRecipientEvents('admin@example.test', undefined, 5)).events).toEqual([]);
  });
  it('never requests delivery reports in the emulator', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch); const api = await load(true);
    expect((await api.readRecipientEvents('admin@example.test', 'ours', 5)).events).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
