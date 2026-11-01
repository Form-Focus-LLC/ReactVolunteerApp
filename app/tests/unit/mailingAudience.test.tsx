import { beforeEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { emptyMailingAudience, mailingEligibility } from '../../../shared/src/mailingAudience';
const h = vi.hoisted(() => ({ change: vi.fn() }));
vi.mock('../../src/libs/callables', () => ({ manageMailingContactsFn: h.change, callableErrorMessage: (_e: unknown, fallback: string) => fallback }));
import MailingAudiencePicker from '../../src/components/admin/MailingAudiencePicker';
import MailingContactSettings from '../../src/components/admin/MailingContactSettings';
const contacts = [
  { id: 'news', email: 'news@test.org', status: 'subscribed', preferences: { newsletters: true, reminders: false } },
  { id: 'reminder', email: 'reminder@test.org', status: 'subscribed', preferences: { newsletters: false, reminders: true } },
  { id: 'archived', email: 'old@test.org', status: 'archived', preferences: { newsletters: true, reminders: true } },
];
const groups = [{ id: 'cleanup', name: 'Creek cleanup' }];
beforeEach(() => { h.change.mockReset().mockResolvedValue({ data: { eligible: 1, excluded: 1, duplicates: 1, updated: 2 } }); });
it('never infers a permission from subscribed status or group membership', () => {
  expect(mailingEligibility({ status: 'subscribed' }, 'newsletters')).toBe(false);
  expect(mailingEligibility(contacts[0], 'newsletters')).toBe(true);
  expect(mailingEligibility(contacts[0], 'reminders')).toBe(false);
  expect(mailingEligibility(contacts[2], 'newsletters')).toBe(false);
  expect(mailingEligibility({ ...contacts[0], unsubscribedAt: 'yesterday' }, 'newsletters')).toBe(false);
  expect(mailingEligibility({ ...contacts[0], source: 'website' }, 'newsletters')).toBe(false);
  expect(mailingEligibility({ ...contacts[0], source: 'website', mailboxConfirmedAt: 'today' }, 'newsletters')).toBe(true);
  expect(mailingEligibility({ ...contacts[0], source: 'website', consentMethod: 'single-opt-in', consentRecordedAt: 'today' }, 'newsletters')).toBe(true);
  expect(mailingEligibility({ ...contacts[0], source: 'website', consentMethod: 'single-opt-in' }, 'newsletters')).toBe(false);
  expect(mailingEligibility({ ...contacts[0], source: 'website', consentMethod: 'single-opt-in', consentRecordedAt: 'today', unsubscribedAt: 'yesterday' }, 'newsletters')).toBe(false);
});
it('selects people and groups, removes chips, and clears stale reviews when message type changes', async () => {
  function Harness() { const [value, onChange] = useState(emptyMailingAudience); return <MailingAudiencePicker value={value} onChange={onChange} contacts={contacts} groups={groups} disabled={false} />; }
  render(<Harness />); const user = userEvent.setup();
  await user.click(screen.getByText('Add people or groups'));
  await user.click(screen.getByLabelText('Creek cleanup'));
  await user.click(screen.getByLabelText('news@test.org'));
  expect(screen.getByLabelText('reminder@test.org (not eligible for this message type)')).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Review recipient count' }));
  expect(h.change).toHaveBeenCalledWith({ action: 'previewAudience', audience: { topic: 'newsletters', contactIds: ['news'], groupIds: ['cleanup'] } });
  expect(await screen.findByRole('status')).toHaveTextContent('1 eligible unique addresses');
  await user.selectOptions(screen.getByLabelText('Message type'), 'reminders');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  await user.click(screen.getByLabelText('Remove recipient news@test.org'));
  await user.click(screen.getByLabelText('Remove group Creek cleanup'));
  expect(screen.getByText('No recipients selected.')).toBeInTheDocument();
});
it('requires permission evidence for enabling a topic and never combines membership with consent', async () => {
  const saved = vi.fn(); render(<MailingContactSettings contacts={contacts.slice(0, 2)} groups={groups} onClose={vi.fn()} onSaved={saved} />);
  const user = userEvent.setup();
  await user.selectOptions(screen.getByLabelText('Change'), 'preferences');
  await user.click(screen.getByLabelText('Event reminders'));
  await user.click(screen.getByLabelText('I reviewed all selected contacts and have permission for every enabled email type.'));
  expect(screen.getByRole('button', { name: 'Save contact settings' })).toBeDisabled();
  await user.type(screen.getByLabelText('Permission source'), 'Signed reminder signup');
  await user.click(screen.getByLabelText('I reviewed all selected contacts and have permission for every enabled email type.'));
  await user.click(screen.getByRole('button', { name: 'Save contact settings' }));
  expect(h.change).toHaveBeenCalledWith({ action: 'preferences', ids: ['news', 'reminder'], confirmed: true, consentConfirmed: true,
    consentSource: 'Signed reminder signup', preferences: { newsletters: false, reminders: true } });
  expect(saved).toHaveBeenCalled();
});
