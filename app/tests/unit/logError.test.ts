import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../../src/libs/callables', () => ({ logClientErrorFn: h.send }));
import { logError } from '../../src/utils/logError';
import { addBreadcrumb, noteErrorOperation } from '../../src/utils/diagnosticContext';
beforeEach(() => { h.send.mockReset().mockResolvedValue({}); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
it('persists the operation, original causes, component stack and recent callable steps', async () => {
  const error = Object.assign(new Error('Failed', { cause: new Error('Original timeout') }), { code: 'functions/internal' });
  addBreadcrumb('callable', 'saveNewsletterDraft', 'started');
  addBreadcrumb('callable', 'saveNewsletterDraft', 'failed');
  noteErrorOperation(error, 'saveNewsletterDraft', 'app/src/libs/callables.ts');
  await logError(error, 'AdminNewsletter-save', { source: 'app/src/components/admin/AdminNewsletter.tsx', componentStack: 'at Newsletter', body: 'do not collect this' });
  const payload = h.send.mock.calls[0][0];
  expect(payload.diagnostics.operation).toBe('saveNewsletterDraft');
  expect(payload.diagnostics.causes[0].message).toBe('Original timeout');
  expect(payload.diagnostics.breadcrumbs.at(-1).status).toBe('failed');
  expect(payload.extra.componentStack).toBe('at Newsletter');
  expect(JSON.stringify(payload)).not.toContain('do not collect this');
  await logError(error, 'second catch');
  await logError(new Error('Wrapped', { cause: error }), 'third catch');
  expect(h.send).toHaveBeenCalledTimes(1);
});
it('never throws or recursively reports when the logging transport fails', async () => {
  h.send.mockRejectedValue(new Error('logging unavailable'));
  await expect(logError(new Error('Original failure'), 'test')).resolves.toBeUndefined();
  expect(h.send).toHaveBeenCalledTimes(1);
});
