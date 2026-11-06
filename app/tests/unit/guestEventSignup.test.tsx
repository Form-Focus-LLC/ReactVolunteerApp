import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import GuestEventSignup from '../../src/components/events/GuestEventSignup';
import GuestEventDeletion from '../../src/components/events/GuestEventDeletion';
import { DEFAULT_EVENT_REGISTRATION } from '@watershed/shared';

const h = vi.hoisted(() => ({ submit: vi.fn(), remove: vi.fn(), download: vi.fn() }));
vi.mock('../../src/services/guestEvents', () => ({ submitGuestEventRegistration: h.submit, requestGuestEventDeletion: h.remove,
  downloadGuestReceipt: h.download,
  newGuestReceipt: () => ({ requestId: 'a'.repeat(32), deletionToken: 'b'.repeat(64) }) }));
vi.mock('../../src/libs/callables', () => ({ callableErrorMessage: (_error: unknown, fallback: string) => fallback }));
vi.mock('../../src/components/shared/AppLink', () => ({ default: ({ to, children, ...props }: any) => <a href={to} {...props}>{children}</a> }));
const event = { id: 'cleanup', date: '2099-06-15', time: '10:00', registration: { ...DEFAULT_EVENT_REGISTRATION, guestEnabled: true, endTime: '12:00' } };
beforeEach(() => { h.submit.mockReset(); h.remove.mockReset(); h.download.mockReset(); });

it('registers without an account or email and reuses the same receipt after an uncertain response', async () => {
  h.submit.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ data: { id: 'a'.repeat(32), submittedAt: '2026-11-06T12:00:00Z' } });
  render(<GuestEventSignup event={event} />);
  const user = userEvent.setup();
  expect(screen.queryByRole('textbox', { name: /email/i })).not.toBeInTheDocument();
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  await user.type(screen.getByRole('textbox', { name: 'First name' }), 'Jane');
  await user.type(screen.getByRole('textbox', { name: 'Last name' }), 'Neighbor');
  await user.click(screen.getByRole('checkbox'));
  await user.click(screen.getByRole('button', { name: 'Submit guest registration' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not confirm/i);
  await user.click(screen.getByRole('button', { name: 'Submit guest registration' }));
  expect(await screen.findByText(/registration has been saved/i)).toBeInTheDocument();
  expect(h.submit.mock.calls[0][0]).toEqual(h.submit.mock.calls[1][0]);
  expect(h.submit.mock.calls[0][0]).not.toHaveProperty('email');
  expect(screen.getByRole('textbox', { name: 'Private deletion code' })).toHaveValue('b'.repeat(64));
  await user.click(screen.getByRole('button', { name: 'Save private receipt' }));
  expect(h.download).toHaveBeenCalledWith(expect.objectContaining({ id: 'a'.repeat(32), deletionToken: 'b'.repeat(64), eventDate: event.date }));
  h.download.mockImplementationOnce(() => { throw new Error('Download unavailable'); });
  await user.click(screen.getByRole('button', { name: 'Save private receipt' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/copy the receipt and private deletion code/i);
  expect(screen.getByRole('textbox', { name: 'Private deletion code' })).toHaveValue('b'.repeat(64));
});

it('requires explicit deletion confirmation and never sends the code in a URL', async () => {
  h.remove.mockResolvedValue({ data: { message: 'Request received.' } });
  render(<GuestEventDeletion />);
  const user = userEvent.setup();
  expect(screen.getByRole('button', { name: 'Request deletion' })).toBeDisabled();
  await user.type(screen.getByRole('textbox', { name: 'Registration receipt' }), 'a'.repeat(32));
  await user.type(screen.getByRole('textbox', { name: 'Private deletion code' }), 'b'.repeat(64));
  await user.click(screen.getByRole('checkbox'));
  await user.click(screen.getByRole('button', { name: 'Request deletion' }));
  await waitFor(() => expect(h.remove).toHaveBeenCalledWith({ id: 'a'.repeat(32), deletionToken: 'b'.repeat(64), confirmed: true }));
  expect(await screen.findByRole('status')).toHaveTextContent('Request received.');
  expect(screen.getByRole('textbox', { name: 'Private deletion code' })).toHaveValue('');
});
