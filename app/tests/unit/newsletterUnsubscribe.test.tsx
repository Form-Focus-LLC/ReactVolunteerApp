import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NewsletterUnsubscribe from '../../src/components/NewsletterUnsubscribe';
vi.mock('../../src/utils/logError', () => ({ logError: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });
describe('Newsletter unsubscribe', () => {
  it('requires a deliberate click and only shows success after backend acknowledgement', async () => {
    const token = 'a'.repeat(64);
    window.history.replaceState(null, '', `/newsletter/unsubscribe#${token}`);
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    vi.stubGlobal('fetch', fetch);
    render(<NewsletterUnsubscribe />);
    expect(fetch).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Unsubscribe from newsletters' }));
    expect(await screen.findByRole('status')).toHaveTextContent('unsubscribed from newsletters');
    expect(screen.getByRole('status')).toHaveTextContent('event reminders are unchanged');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ token });
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(window.location.hash).toBe('');
  });
  it('does not claim success on provider/backend failure', async () => {
    window.history.replaceState(null, '', `/newsletter/unsubscribe#${'b'.repeat(64)}`);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 503 })));
    render(<NewsletterUnsubscribe />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Unsubscribe from newsletters' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not confirm');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button')).toBeEnabled();
  });
  it('rejects malformed links without making a request', () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    render(<NewsletterUnsubscribe />);
    expect(screen.getByRole('alert')).toHaveTextContent('Open the unsubscribe link');
    expect(screen.queryByRole('button')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
