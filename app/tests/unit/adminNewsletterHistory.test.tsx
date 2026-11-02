import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const h = vi.hoisted(() => ({ load: vi.fn(), detail: vi.fn() }));
vi.mock('../../src/services/newsletters', () => ({ loadNewsletterHistory: h.load, loadNewsletterHistoryDetail: h.detail }));
import AdminNewsletterHistory from '../../src/components/admin/AdminNewsletterHistory';
beforeEach(() => { h.load.mockReset(); h.detail.mockReset(); });
it('shows real outcomes, pages tied records without duplicates, and opens retained content', async () => {
  const first = { id: 'one', subject: 'Creek update', at: '2026-11-01T12:00:00Z', revision: 1, count: 2, status: 'accepted', hasSnapshot: true };
  h.load.mockResolvedValueOnce({ items: [first], nextCursor: { at: first.at, id: first.id } }).mockResolvedValueOnce({ items: [first, { ...first, id: 'two', subject: 'Older issue', status: 'unknown' }], nextCursor: null });
  h.detail.mockResolvedValue({ ...first, content: { body: '<script>literal content</script>' }, message: 'Accepted; inbox delivery unconfirmed.' });
  render(<AdminNewsletterHistory />); const user = userEvent.setup();
  expect(await screen.findByText('Accepted by Brevo')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Load older newsletters' }));
  expect(await screen.findByText('Older issue')).toBeInTheDocument(); expect(screen.getAllByText('Creek update')).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'View newsletter Creek update' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('<script>literal content</script>');
  expect(document.querySelector('script')).toBeNull();
});
it('separates empty test history and lets an administrator retry a failed load', async () => {
  h.load.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ items: [], nextCursor: null });
  render(<AdminNewsletterHistory />); const user = userEvent.setup();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
  await user.click(screen.getByRole('button', { name: 'Refresh history' }));
  expect(await screen.findByText('No newsletters recorded yet')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('History type'), 'tests');
  expect(await screen.findByText('No test emails recorded yet')).toBeInTheDocument();
  expect(h.load).toHaveBeenLastCalledWith('tests');
});
