import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const h = vi.hoisted(() => ({ history: vi.fn() }));
vi.mock('../../src/libs/callables', () => ({ getMailingContactHistoryFn: h.history, callableErrorMessage: (_e: unknown, fallback: string) => fallback }));
import MailingContactHistory from '../../src/components/admin/MailingContactHistory';

beforeEach(() => h.history.mockReset());
it('separates provider acceptance from delivery and refreshes only a selected stored message', async () => {
  const message = { id: 'message', source: 'emailSchedules', subject: 'Creek cleanup', status: 'accepted', providerMessageId: 'provider-id', events: [], at: '2026-10-31T12:00:00Z' };
  h.history.mockResolvedValueOnce({ data: { messages: [message], note: 'Recorded tests only.' } })
    .mockResolvedValueOnce({ data: { messages: [{ ...message, events: [{ status: 'delivered', at: message.at }], checkedAt: message.at }], note: 'Recorded tests only.' } });
  render(<MailingContactHistory contact={{ id: 'contact', email: 'a@test.org', contactId: 'uid' }} onClose={() => {}} />);
  expect(await screen.findByText('Creek cleanup')).toBeInTheDocument();
  expect(screen.getByText(/No provider delivery events recorded/)).toBeInTheDocument();
  expect(screen.getByText(/Accepted means Brevo accepted/)).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh delivery report' }));
  expect(h.history).toHaveBeenLastCalledWith({ id: 'contact', refresh: { source: 'emailSchedules', id: 'message' } });
  expect(await screen.findByText(/^delivered ·/)).toBeInTheDocument();
});
it('keeps the cached history visible if a report refresh fails', async () => {
  h.history.mockResolvedValueOnce({ data: { messages: [{ id: 'message', source: 'emailSchedules', subject: 'Kept history', status: 'unknown', providerMessageId: 'provider-id', events: [] }], note: '' } })
    .mockRejectedValueOnce(new Error('unavailable'));
  render(<MailingContactHistory contact={{ id: 'contact', email: 'a@test.org' }} onClose={() => {}} />);
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Refresh delivery report' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Previously recorded history is unchanged');
  expect(screen.getByText('Kept history')).toBeInTheDocument();
});
