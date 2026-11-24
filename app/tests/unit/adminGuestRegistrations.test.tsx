import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import AdminGuestRegistrations from '../../src/components/admin/AdminGuestRegistrations';

const h = vi.hoisted(() => ({ manage: vi.fn(), download: vi.fn() }));
vi.mock('../../src/services/guestEvents', () => ({ manageGuestEventRegistrations: h.manage }));
vi.mock('../../src/services/mailingListExport', () => ({ downloadCsv: h.download }));
vi.mock('../../src/libs/callables', () => ({ callableErrorMessage: (_error: unknown, fallback: string) => fallback }));
beforeEach(() => { h.manage.mockReset(); h.download.mockReset(); });

it('distinguishes a pending load from an empty roster and allows retry after failure', async () => {
  let rejectLoad!: (reason: Error) => void;
  h.manage.mockReturnValueOnce(new Promise((_resolve, reject) => { rejectLoad = reject; }))
    .mockResolvedValueOnce({ data: { items: [] } });
  render(<AdminGuestRegistrations eventId="cleanup" />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading guest registrations');
  expect(screen.queryByText('No guest registrations yet.')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export registrations CSV' })).toBeDisabled();
  rejectLoad(new Error('offline'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
  await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('No guest registrations yet.')).toBeInTheDocument();
});

it('prioritizes deletion requests, filters the roster, and requires review before erasing a record', async () => {
  const base = { eventDate: '2099-06-15', submittedAt: '2026-11-06T12:00:00Z', consentVersion: 'v1' };
  const active = { ...base, id: 'active', firstName: 'Alex', lastName: 'Neighbor', status: 'registered' };
  const requested = { ...base, id: 'requested', firstName: 'Sam', lastName: 'Neighbor', status: 'deletion-requested' };
  h.manage.mockResolvedValueOnce({ data: { items: [active, requested] } })
    .mockResolvedValueOnce({ data: { ok: true } })
    .mockResolvedValueOnce({ data: { items: [active] } });
  render(<AdminGuestRegistrations eventId="cleanup" />);
  const user = userEvent.setup();
  expect(await screen.findByText('1 registered · 1 deletion request')).toBeInTheDocument();
  expect(within(screen.getAllByRole('row')[1]).getByText('Sam Neighbor')).toBeInTheDocument();
  await user.click(screen.getByRole('checkbox', { name: 'Show deletion requests only' }));
  expect(screen.queryByText('Alex Neighbor')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Delete registration for Sam Neighbor' }));
  expect(screen.getByRole('button', { name: 'Confirm deletion' })).toBeDisabled();
  await user.click(screen.getByRole('checkbox', { name: /reviewed any exported/i }));
  await user.click(screen.getByRole('button', { name: 'Confirm deletion' }));
  await waitFor(() => expect(h.manage).toHaveBeenCalledWith({ action: 'delete', eventId: 'cleanup', id: 'requested', confirmed: true }));
  expect(await screen.findByText('No deletion requests to review.')).toBeInTheDocument();
  expect(screen.queryByText('Sam Neighbor')).not.toBeInTheDocument();
});
