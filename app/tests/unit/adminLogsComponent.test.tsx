import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({
  ctx: {} as any,
  fetchAll: vi.fn(),
  exportAll: vi.fn(),
}));

vi.mock('../../src/context/AppContext', () => ({ useApp: () => h.ctx }));
vi.mock('../../src/services/adminLogs', () => ({
  fetchAllAdminLogs: h.fetchAll,
  exportAllAdminLogs: h.exportAll,
}));

import AdminLogs from '../../src/components/admin/AdminLogs';

beforeEach(() => {
  h.fetchAll.mockReset();
  h.exportAll.mockReset();
  h.ctx = {
    adminAuditLogs: [{
      id: 'a1', action: 'forum-post.delete', summary: 'Deleted forum post', actorEmail: 'admin@example.test',
      resourceType: 'forum-post', tags: ['admin-action', 'forum-post'], createdAt: { toMillis: () => 200 },
    }],
    errorLogs: [{
      id: 'e1', context: 'event-load', message: 'Could not load event', tags: ['error', 'event'],
      createdAt: { toMillis: () => 100 },
    }],
  };
});

describe('AdminLogs', () => {
  it('identifies older nameless entries by UID without presenting a current name as a historical snapshot', async () => {
    h.ctx.adminAuditLogs[0].actorUid = 'legacy-admin';
    h.ctx.allUsers = [{ id: 'legacy-admin', userName: 'river-admin' }];
    render(<AdminLogs />);
    const summary = screen.getByText('Deleted forum post').closest('summary')!;
    expect(summary).toHaveTextContent('@river-admin (current profile)');
    await userEvent.click(summary);
    expect(screen.getByText(/this older record did not retain a name/)).toBeVisible();
  });
  it('names the administrator on the row and preserves account identification in its details', async () => {
    Object.assign(h.ctx.adminAuditLogs[0], { actorUid: 'unique-admin-account', actorName: '@river-admin' });
    render(<AdminLogs />);
    const summary = screen.getByText('Deleted forum post').closest('summary')!;
    expect(summary).toHaveTextContent('Admin: @river-admin · ID unique-a');
    expect(summary).not.toHaveTextContent('admin@example.test');
    await userEvent.click(summary);
    expect(screen.getByText('unique-admin-account')).toBeVisible();
    expect(screen.getByText('admin@example.test')).toBeVisible();
  });
  it('searches new diagnostic fields and tolerates legacy records without them', async () => {
    h.ctx.errorLogs[0].diagnostics = { operation: 'saveNewsletterDraft' };
    render(<AdminLogs />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Search activity logs' }), 'saveNewsletterDraft');
    expect(screen.getByText('Could not load event')).toBeVisible();
    expect(screen.queryByText('Deleted forum post')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search activity logs' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Search activity logs' }), 'no-such-operation');
    expect(screen.getByText('No logs match this filter.')).toBeVisible();
  });
  it('expands a row with keyboard access and shows recorded diagnostic context', async () => {
    h.ctx.errorLogs[0] = { ...h.ctx.errorLogs[0], stack: 'Error: failed\n at loadEvent (events.ts:42)',
      extra: { eventId: 'event-1', stage: 'load' }, count: 3,
      diagnostics: { operation: 'Load the selected event', source: 'app/src/services/events.ts',
        error: { code: 'functions/unavailable' },
        breadcrumbs: [{ at: '2026-11-02T15:07:00Z', category: 'callable', action: 'getEvent', status: 'failed' }],
        causes: [{ name: 'TimeoutError', message: 'Request timed out', stack: 'at fetchEvent' }] } };
    render(<AdminLogs />);
    const summary = screen.getByText('Could not load event').closest('summary')!;
    expect(summary.parentElement).not.toHaveAttribute('open');
    await userEvent.click(summary);
    expect(summary.parentElement).toHaveAttribute('open');
    expect(screen.getByText('Load the selected event')).toBeVisible();
    expect(screen.getByText('app/src/services/events.ts')).toBeVisible();
    expect(screen.getByText(/events.ts:42/)).toBeVisible();
    expect(screen.getByText(/Request timed out/)).toBeVisible();
    expect(screen.getByText(/getEvent/)).toBeVisible();
    expect(screen.getByText(/event-1/)).toBeVisible();
    // Native summary supplies Enter/Space behavior without a nested custom button.
    expect(summary.tagName).toBe('SUMMARY');
    await userEvent.click(summary);
    expect(screen.getByText('Load the selected event')).not.toBeVisible();
  });
  it('shows the verified administrator and filters by tag', async () => {
    render(<AdminLogs />);
    expect(screen.getByText(/admin@example\.test/)).toBeInTheDocument();
    expect(screen.getByText('Deleted forum post')).toBeInTheDocument();
    expect(screen.getByText('Could not load event')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'error (1)' }));
    expect(screen.queryByText('Deleted forum post')).not.toBeInTheDocument();
    expect(screen.getByText('Could not load event')).toBeInTheDocument();
  });

  it('pulls all logs and exports a complete CSV on request', async () => {
    h.fetchAll.mockResolvedValue([]);
    h.exportAll.mockResolvedValue({ count: 42, filename: 'logs.csv' });
    render(<AdminLogs />);

    await userEvent.click(screen.getByRole('button', { name: /load all/i }));
    expect(h.fetchAll).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/loaded all 0 log entries/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /export all csv/i }));
    expect(h.exportAll).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/downloaded 42 entries as logs.csv/i)).toBeInTheDocument();
  });

  it('keeps receiving live errors after loading history and clears restrictive filters', async () => {
    h.fetchAll.mockResolvedValue([]);
    const { rerender } = render(<AdminLogs />);
    await userEvent.click(screen.getByRole('button', { name: /load all/i }));
    await screen.findByText(/loaded all 0 log entries/i);
    h.ctx = { ...h.ctx, errorLogs: [...h.ctx.errorLogs, {
      id: 'new-error', context: 'AccountSettings-saveProfile', message: 'Your account profile is unavailable.',
      actorEmail: 'member@example.test', createdAt: 300,
    }] };
    rerender(<AdminLogs />);
    expect(screen.getByText('Your account profile is unavailable.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'account-profile (1)' }));
    expect(screen.queryByText('Deleted forum post')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('Deleted forum post')).toBeInTheDocument();
  });
});
