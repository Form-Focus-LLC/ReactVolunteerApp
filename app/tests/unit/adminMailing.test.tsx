import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const h = vi.hoisted(() => ({ change: vi.fn(), profile: vi.fn(), context: {} as any }));
vi.mock('@runtime/app-context', () => ({ useApp: () => h.context }));
vi.mock('../../src/libs/callables', () => ({ manageMailingContactsFn: h.change, callableErrorMessage: (_e: unknown, fallback: string) => fallback }));
vi.mock('../../src/services/mailingListExport', () => ({ exportMailingListCsv: vi.fn() }));
vi.mock('../../src/components/admin/AdminNewsletter', () => ({ default: () => null }));
vi.mock('../../src/components/admin/AdminEmailSettings', () => ({ default: () => null }));
vi.mock('../../src/components/admin/ContactCsvImport', () => ({ default: () => null }));
vi.mock('../../src/components/admin/MailingContactHistory', () => ({ default: ({ contact }: any) => <div>History for {contact.email}</div> }));
vi.mock('../../src/components/admin/AdminNewsletterTemplates', () => ({ default: () => <p>Template library</p> }));
vi.mock('../../src/components/admin/AdminNewsletterHistory', () => ({ default: () => <p>Newsletter send records</p> }));
import AdminMailing from '../../src/components/admin/AdminMailing';
beforeEach(() => {
  h.change.mockReset().mockImplementation(async (input: any) => ({ data: input.action === 'listGroups' ? { groups: [] } : input.action === 'delete' ? { deleted: 1 } : { archived: 1 } })); h.profile.mockReset();
  h.context = { isAdmin: true, openProfileForUser: h.profile, allUsers: [{ id: 'user-id' }], mailingList: [
    { id: 'contact', contactId: 'user-id', userId: 'user-id', email: 'a@test.org', source: 'admin-csv', importedAt: '2026-10-31T12:00:00Z', addedAt: '2026-10-31T12:00:00Z' },
    { id: 'old', email: 'archived@test.org', status: 'archived' },
  ] };
});
it('requires confirmation for a bounded selected archive and can cancel it', async () => {
  render(<AdminMailing />); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Contacts' }));
  expect(screen.queryByText('archived@test.org')).not.toBeInTheDocument();
  await user.click(screen.getByLabelText('Select a@test.org'));
  await user.click(screen.getByRole('button', { name: 'Archive selected (1)' }));
  expect(h.change).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'archive' }));
  await user.click(screen.getByRole('button', { name: /^Cancel$/ }));
  expect(h.change).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'archive' }));
  await user.click(screen.getByRole('button', { name: 'Archive selected (1)' }));
  await user.click(screen.getByRole('button', { name: 'Confirm selected contacts' }));
  expect(h.change).toHaveBeenCalledWith({ action: 'archive', ids: ['contact'], confirmed: true });
  expect(await screen.findByText(/Archived 1 contacts/)).toBeInTheDocument();
});
it('requires explicit destructive confirmation and can cancel permanent removal', async () => {
  render(<AdminMailing />); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Contacts' }));
  await user.click(screen.getByLabelText('Delete a@test.org'));
  expect(screen.getByRole('button', { name: 'Confirm selected contacts' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(h.change).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'delete' }));
  await user.click(screen.getByLabelText('Delete a@test.org'));
  await user.click(screen.getByLabelText('Permanently delete these mailing contacts and their local email history.'));
  await user.click(screen.getByRole('button', { name: 'Confirm selected contacts' }));
  expect(h.change).toHaveBeenCalledWith({ action: 'delete', ids: ['contact'], deleteHistory: true, confirmed: true });
  expect(await screen.findByText(/Permanently deleted 1 mailing contacts/)).toBeInTheDocument();
});
it('shows upload dates, canonical IDs, linked profiles and retained archived history', async () => {
  render(<AdminMailing />); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Contacts' }));
  expect(screen.getByText('user-id')).toBeInTheDocument();
  expect(screen.getAllByText(new Date('2026-10-31T12:00:00Z').toLocaleString())).toHaveLength(2);
  await user.click(screen.getByRole('button', { name: 'View linked profile' }));
  expect(h.profile).toHaveBeenCalledWith('user-id');
  await user.click(screen.getByLabelText('Show archived contacts'));
  expect(screen.getByText('archived@test.org')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Email history' }));
  expect(screen.getByText('History for archived@test.org')).toBeInTheDocument();
});

it('gives groups, templates and sent history dedicated places', async () => {
  render(<AdminMailing />); const user=userEvent.setup();
  await user.click(screen.getByRole('button', { name:'Groups' }));
  expect(screen.getByLabelText('Create a mailing group')).toBeVisible();
  await user.click(screen.getByRole('button', { name:'Sent history' }));
  expect(screen.getByText('Newsletter send records')).toBeVisible();
  await user.click(screen.getByRole('button', { name:'Templates' }));
  expect(screen.getByText('Template library')).toBeVisible();
});
