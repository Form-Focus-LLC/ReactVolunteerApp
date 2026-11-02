import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ invoke: vi.fn(), log: vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => h.invoke }));
vi.mock('../../src/utils/logError', () => ({ logError: h.log }));
import { observedCallable } from '../../src/utils/observedCallable';
import { clientDiagnostics } from '../../src/utils/diagnosticContext';
beforeEach(() => { h.invoke.mockReset(); h.log.mockReset(); });
it('reports a rejected callable even if its consumer catches and swallows it', async () => {
  const failure = new Error('offline'); h.invoke.mockRejectedValue(failure);
  const call = observedCallable({} as any, 'saveNewsletterDraft');
  const input = { body: 'private newsletter' };
  try { await call(input); } catch { /* UI only shows a toast. */ }
  await vi.waitFor(() => expect(h.log).toHaveBeenCalledWith(failure, 'callable:saveNewsletterDraft', { source: 'app/src/utils/observedCallable.ts' }));
  expect(h.invoke).toHaveBeenCalledWith(input);
  const diagnostic = clientDiagnostics(failure, 'generic catch', {});
  expect(diagnostic.operation).toBe('saveNewsletterDraft');
  expect(diagnostic.breadcrumbs.at(-1)?.status).toBe('failed');
  expect(JSON.stringify(diagnostic)).not.toContain('private newsletter');
});
it('returns successful results unchanged and never observes the logger transport', async () => {
  const result = { data: { ok: true } }; h.invoke.mockResolvedValue(result);
  expect(await observedCallable({} as any, 'saveEvent')({})).toBe(result);
  expect(observedCallable({} as any, 'logClientError')).toBe(h.invoke);
  expect(h.log).not.toHaveBeenCalled();
});
