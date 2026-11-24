import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import GuestEventSignup from '../../src/components/events/GuestEventSignup';
import GuestEventDeletion from '../../src/components/events/GuestEventDeletion';
import { DEFAULT_EVENT_REGISTRATION, PLATFORM_LIABILITY_LABEL, APF_WAIVER_LABEL, ADULT_MINOR_RELEASE_LABEL } from '@watershed/shared';

const h = vi.hoisted(() => ({ submit: vi.fn(), remove: vi.fn(), download: vi.fn() }));
vi.mock('../../src/services/guestEvents', () => ({ submitGuestEventRegistration: h.submit, requestGuestEventDeletion: h.remove,
  downloadGuestReceipt: h.download,
  newGuestReceipt: () => ({ requestId: 'a'.repeat(32), deletionToken: 'b'.repeat(64) }) }));
vi.mock('../../src/libs/callables', () => ({ callableErrorMessage: (_error: unknown, fallback: string) => fallback }));
vi.mock('../../src/components/shared/AppLink', () => ({ default: ({ to, children, ...props }: any) => <a href={to} {...props}>{children}</a> }));
const event = { id: 'cleanup', date: '2099-06-15', time: '10:00', registration: { ...DEFAULT_EVENT_REGISTRATION, guestEnabled: true, endTime: '12:00' } };
beforeEach(() => { h.submit.mockReset(); h.remove.mockReset(); h.download.mockReset(); });

it('requires email and all three agreements without verification and reuses the receipt after an uncertain response', async () => {
  h.submit.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ data: { id: 'a'.repeat(32), submittedAt: '2026-11-06T12:00:00Z' } });
  render(<GuestEventSignup event={event} />);
  const user = userEvent.setup();
  expect(screen.getByRole('textbox', { name: 'Email' })).toBeRequired();
  expect(screen.getByText(/All entries are required by GivePulse/)).toBeInTheDocument();
  expect(screen.getAllByRole('checkbox')).toHaveLength(3);
  for (const input of [...screen.getAllByRole('textbox'), ...screen.getAllByRole('checkbox')]) expect(input).toBeRequired();
  for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
  await user.type(screen.getByRole('textbox', { name: 'First Name' }), 'Jane');
  await user.type(screen.getByRole('textbox', { name: 'Last Name' }), 'Neighbor');
  await user.type(screen.getByRole('textbox', { name: 'Email' }), 'jane@example.test');
  await user.click(screen.getByRole('checkbox', { name: PLATFORM_LIABILITY_LABEL }));
  await user.click(screen.getByRole('button', { name: 'Submit registration' }));
  expect(h.submit).not.toHaveBeenCalled();
  await user.click(screen.getByRole('checkbox', { name: APF_WAIVER_LABEL }));
  await user.click(screen.getByRole('button', { name: 'Submit registration' }));
  expect(h.submit).not.toHaveBeenCalled();
  await user.click(screen.getByRole('checkbox', { name: ADULT_MINOR_RELEASE_LABEL }));
  await user.click(screen.getByRole('button', { name: 'Submit registration' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not confirm/i);
  await user.click(screen.getByRole('button', { name: 'Submit registration' }));
  expect(await screen.findByText(/registration has been saved/i)).toBeInTheDocument();
  expect(h.submit.mock.calls[0][0]).toEqual(h.submit.mock.calls[1][0]);
  expect(h.submit.mock.calls[0][0]).toMatchObject({ email: 'jane@example.test', platformLiability: true, apfWaiver: true, adultMinorRelease: true, minors: [] });
  expect(screen.getByRole('textbox', { name: 'Private deletion code' })).toHaveValue('b'.repeat(64));
  await user.click(screen.getByRole('button', { name: 'Save private receipt' }));
  expect(h.download).toHaveBeenCalledWith(expect.objectContaining({ id: 'a'.repeat(32), deletionToken: 'b'.repeat(64), eventDate: event.date }));
  h.download.mockImplementationOnce(() => { throw new Error('Download unavailable'); });
  await user.click(screen.getByRole('button', { name: 'Save private receipt' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/copy the receipt and private deletion code/i);
  expect(screen.getByRole('textbox', { name: 'Private deletion code' })).toHaveValue('b'.repeat(64));
});

it('adds independent required fields and unchecked agreements for each minor and removes only the selected minor', async () => {
  render(<GuestEventSignup event={event} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Add a minor' }));
  const first = within(screen.getByRole('group', { name: 'Minor 1' }));
  expect(first.getAllByRole('checkbox')).toHaveLength(3);
  for (const checkbox of first.getAllByRole('checkbox')) expect(checkbox).toBeRequired();
  for (const textbox of first.getAllByRole('textbox')) expect(textbox).toBeRequired();
  for (const checkbox of first.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
  await user.type(first.getByRole('textbox', { name: 'First Name' }), 'First');
  await user.click(screen.getByRole('button', { name: 'Add a minor' }));
  await user.type(within(screen.getByRole('group', { name: 'Minor 2' })).getByRole('textbox', { name: 'First Name' }), 'Second');
  await user.click(screen.getByRole('button', { name: 'Remove minor 1' }));
  expect(within(screen.getByRole('group', { name: 'Minor 1' })).getByRole('textbox', { name: 'First Name' })).toHaveValue('Second');
  expect(screen.queryByRole('group', { name: 'Minor 2' })).not.toBeInTheDocument();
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
