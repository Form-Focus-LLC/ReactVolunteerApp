import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ ctx: {} as any }));

vi.mock('../../src/context/AppContext', () => ({ useApp: () => h.ctx }));
vi.mock('../../src/utils/logError', () => ({ logError: vi.fn() }));

import AdminDashboard from '../../src/components/admin/AdminDashboard';

function baseCtx(overrides: Record<string, unknown> = {}) {
  return {
    events: [],
    forumPosts: [],
    adminRsvps: [],
    allUserDocs: [],
    volunteers: [],
    mailingList: [],
    pendingDocsCount: 0,
    flaggedPostsCount: 0,
    flaggedRepliesCount: 0,
    allUsers: [],
    errorLogs: [],
    profileMessages: [],
    setAdminTab: vi.fn(),
    setAdminViewThread: vi.fn(),
    setViewingDoc: vi.fn(),
    replyToProfileMessage: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

const message = {
  id: 'm1',
  topic: 'general',
  topicLabel: 'General question',
  message: 'Any updates on the cleanup?',
  userName: 'Member One',
  createdAt: null,
};

beforeEach(() => {
  h.ctx = baseCtx({ profileMessages: [message] });
});

describe('AdminDashboard admin -> member messaging', () => {
  it('sends an admin reply to the selected member message and confirms it', async () => {
    render(<AdminDashboard />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/reply to member one/i), 'Thanks for reaching out!');
    await user.click(screen.getByRole('button', { name: /send reply/i }));

    await waitFor(() => expect(h.ctx.replyToProfileMessage).toHaveBeenCalledWith('m1', 'Thanks for reaching out!'));
    expect(await screen.findByText(/reply sent/i)).toBeInTheDocument();
  });

  it('shows a graceful failure when the reply cannot be sent and keeps the draft', async () => {
    h.ctx = baseCtx({
      profileMessages: [message],
      replyToProfileMessage: vi.fn(() => Promise.reject(new Error('network down'))),
    });
    render(<AdminDashboard />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/reply to member one/i), 'Thanks!');
    await user.click(screen.getByRole('button', { name: /send reply/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/network down/i);
    expect(screen.getByLabelText(/reply to member one/i)).toHaveValue('Thanks!');
  });

  it('requires reply text before sending', async () => {
    render(<AdminDashboard />);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /send reply/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/please enter a reply/i);
    expect(h.ctx.replyToProfileMessage).not.toHaveBeenCalled();
  });

  it('shows an existing admin reply and warns that a new reply replaces it', async () => {
    h.ctx = baseCtx({
      profileMessages: [{ ...message, adminReply: 'Already answered.', status: 'replied' }],
    });
    render(<AdminDashboard />);
    await userEvent.click(screen.getByRole('button', { name: /^all/i }));
    expect(screen.getByText('Already answered.')).toBeInTheDocument();
    expect(screen.getByText(/replaces your previous reply/i)).toBeInTheDocument();
  });

  it('shows the full text of a long message, line breaks included', () => {
    const long = `First paragraph about the creek.\n\n${'Lots of detail. '.repeat(25)}The very last sentence.`;
    h.ctx = baseCtx({ profileMessages: [{ ...message, message: long }] });
    render(<AdminDashboard />);
    const detail = screen.getByRole('article', { name: /message from member one/i });
    expect(within(detail).getByText(/the very last sentence/i)).toHaveClass('whitespace-pre-wrap');
  });

  it('replies to the specific message picked from the list', async () => {
    h.ctx = baseCtx({
      profileMessages: [
        message,
        { id: 'm2', topicLabel: 'Events', message: 'Can I bring my kids?', userName: 'Member Two', createdAt: null },
      ],
    });
    render(<AdminDashboard />);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /events from member two/i }));
    await user.type(screen.getByLabelText(/reply to member two/i), 'Yes, kids are welcome.');
    await user.click(screen.getByRole('button', { name: /send reply/i }));

    await waitFor(() => expect(h.ctx.replyToProfileMessage).toHaveBeenCalledWith('m2', 'Yes, kids are welcome.'));
  });

  it('keeps the open message and its draft when a new message arrives or the admin switches messages', async () => {
    const second = { id: 'm2', topicLabel: 'Events', message: 'Can I bring my kids?', userName: 'Member Two', createdAt: null };
    h.ctx = baseCtx({ profileMessages: [message, second] });
    const { rerender } = render(<AdminDashboard />);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /events from member two/i }));
    await user.type(screen.getByLabelText(/reply to member two/i), 'Half-written reply');

    h.ctx = baseCtx({
      profileMessages: [{ id: 'm3', topicLabel: 'Other', message: 'Hello', userName: 'Member Three', createdAt: null }, message, second],
    });
    rerender(<AdminDashboard />);
    expect(screen.getByLabelText(/reply to member two/i)).toHaveValue('Half-written reply');

    await user.click(screen.getByRole('button', { name: /general question from member one/i }));
    expect(screen.getByLabelText(/reply to member one/i)).toHaveValue('');
    await user.click(screen.getByRole('button', { name: /events from member two/i }));
    expect(screen.getByLabelText(/reply to member two/i)).toHaveValue('Half-written reply');
  });

  it('restores an unsent reply after the inbox remounts', async () => {
    h.ctx = baseCtx({ currentUser: { id: 'admin-one' }, profileMessages: [message] });
    const first = render(<AdminDashboard />);
    await userEvent.type(screen.getByLabelText(/reply to member one/i), 'Draft for this message');
    first.unmount();
    render(<AdminDashboard />);
    expect(screen.getByLabelText(/reply to member one/i)).toHaveValue('Draft for this message');
  });

  it('keeps reply drafts private when administrators switch accounts', async () => {
    h.ctx = baseCtx({ currentUser: { id: 'admin-one' }, profileMessages: [message] });
    const { rerender } = render(<AdminDashboard />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/reply to member one/i), 'First admin draft');

    h.ctx = baseCtx({ currentUser: { id: 'admin-two' }, profileMessages: [message] });
    rerender(<AdminDashboard />);
    expect(screen.getByLabelText(/reply to member one/i)).toHaveValue('');
    await user.type(screen.getByLabelText(/reply to member one/i), 'Second admin draft');

    h.ctx = baseCtx({ currentUser: { id: 'admin-one' }, profileMessages: [message] });
    rerender(<AdminDashboard />);
    expect(screen.getByLabelText(/reply to member one/i)).toHaveValue('First admin draft');
  });

  it('sends once and preserves text added while a reply is in flight', async () => {
    let complete!: () => void;
    const pending = new Promise<void>(resolve => { complete = resolve; });
    h.ctx = baseCtx({ profileMessages: [message], replyToProfileMessage: vi.fn(() => pending) });
    render(<AdminDashboard />);
    const user = userEvent.setup();
    const field = screen.getByLabelText(/reply to member one/i);
    await user.type(field, 'First');
    await user.click(screen.getByRole('button', { name: /send reply/i }));
    expect(screen.getByRole('button', { name: /sending/i })).toBeDisabled();
    await user.type(field, ' more');
    expect(h.ctx.replyToProfileMessage).toHaveBeenCalledTimes(1);
    complete();
    await screen.findByText(/reply sent/i);
    expect(field).toHaveValue(' more');
  });

  it('keeps an answered message open with its confirmation under the needs-reply filter', async () => {
    const { rerender } = render(<AdminDashboard />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/reply to member one/i), 'Done.');
    await user.click(screen.getByRole('button', { name: /send reply/i }));
    await screen.findByText(/reply sent/i);

    h.ctx = baseCtx({ profileMessages: [{ ...message, adminReply: 'Done.', status: 'replied' }] });
    rerender(<AdminDashboard />);
    expect(screen.getByText(/all caught up/i)).toBeInTheDocument();
    expect(screen.getByText(/reply sent/i)).toBeInTheDocument();
    expect(screen.getByText('Done.')).toBeInTheDocument();
  });
});
