import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const mocks = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(), send: vi.fn(), subscribers: vi.fn(), admin: true }));
vi.mock('@runtime/app-context', () => ({ useApp: () => ({ isAdmin: mocks.admin }) }));
vi.mock('../../src/services/newsletters', () => ({ loadNewsletterDraft: mocks.load, saveNewsletterDraft: mocks.save, sendNewsletterTest: mocks.send, sendNewsletter: mocks.subscribers }));
vi.mock('../../src/libs/callables', () => ({ manageMailingContactsFn: vi.fn(), callableErrorMessage: (_e: unknown, fallback: string) => fallback }));
import AdminNewsletter from '../../src/components/admin/AdminNewsletter';
const draft = { subject: 'Creek cleanup', body: 'Join us Saturday.', revision: 1, lastTest: null, sender: { name: 'Friends of Tillery Street', email: 'no-reply@tillerystreetvolunteers.org' }, testRecipient: 'admin@example.test', configured: true, subscriberSendingEnabled: false };
beforeEach(() => { mocks.admin = true; mocks.load.mockReset().mockResolvedValue(draft); mocks.save.mockReset(); mocks.send.mockReset(); });
describe('AdminNewsletter', () => {
  it('requires separate subscriber confirmation and blocks a repeated revision', async () => {
    mocks.load.mockResolvedValue({ ...draft, subscriberSendingEnabled: true, audience: { topic: 'newsletters', contactIds: ['one'], groupIds: [] } });
    mocks.subscribers.mockResolvedValue({ revision: 1, count: 1, status: 'accepted', message: 'Accepted for subscribers.' });
    render(<AdminNewsletter />);
    const button = await screen.findByRole('button', { name: 'Send newsletter to selected subscribers' });
    expect(button).toBeDisabled();
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox', { name: /I have reviewed the saved newsletter/ }));
    await user.click(button);
    expect(mocks.subscribers).toHaveBeenCalledExactlyOnceWith(1);
    expect(button).toBeDisabled();
  });
  it('loads saved content and requires explicit test confirmation', async () => {
    mocks.send.mockResolvedValue({ status: 'accepted', revision: 1, campaignId: 5, to: draft.testRecipient, message: 'Brevo accepted the test.' });
    render(<AdminNewsletter />);
    expect(await screen.findByLabelText('Newsletter subject')).toHaveValue(draft.subject);
    expect(screen.getByLabelText('Newsletter message')).toHaveTextContent(draft.body);
    const send = screen.getByRole('button', { name: 'Send test to my email' });
    expect(send).toBeDisabled();
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox'));
    await user.click(send);
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith(1);
    expect(await screen.findByText(/Brevo campaign ID: 5/)).toBeInTheDocument();
    expect(send).toBeDisabled();
  });
  it('invalidates confirmation on edit and saves before testing', async () => {
    mocks.save.mockResolvedValue({ ...draft, subject: 'Creek cleanup!', revision: 2 });
    render(<AdminNewsletter />);
    const subject = await screen.findByLabelText('Newsletter subject');
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox'));
    await user.type(subject, '!');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Send test to my email' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save newsletter draft' }));
    expect(mocks.save).toHaveBeenCalledWith({ subject: 'Creek cleanup!', body: draft.body, revision: 1, audience: { topic: 'newsletters', contactIds: [], groupIds: [] }, richDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: draft.body }] }] } });
    expect(await screen.findByText('Draft saved. No email was sent.')).toBeInTheDocument();
  });
  it('renders HTML as text and blocks unresolved sends', async () => {
    mocks.load.mockResolvedValue({ ...draft, body: '<img src=x onerror=alert(1)>', lastTest: { status: 'unknown', revision: 1, message: 'Unconfirmed' } });
    const { container } = render(<AdminNewsletter />);
    await screen.findByLabelText('Newsletter subject');
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('automatic resending is blocked');
  });
  it('does not load for non-admins', () => {
    mocks.admin = false;
    const { container } = render(<AdminNewsletter />);
    expect(container).toBeEmptyDOMElement(); expect(mocks.load).not.toHaveBeenCalled();
  });
});
