import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { desktopRuntimeBoundary } from '../runtime-boundary';
it('rejects web runtime imports in both development and production builds', () => {
  const root = path.resolve('/workspace/desktop');
  const plugin = desktopRuntimeBoundary(root);
  const load = plugin.load as Function;
  const context = { error: vi.fn((message: string) => { throw new Error(message); }) };
  for (const file of ['firebase.ts', 'context/AppContext.tsx']) {
    expect(() => load.call(context, `/workspace/app/src/${file}?v=test`)).toThrow(/Shared components must use @runtime/);
  }
  expect(load.call(context, '/workspace/desktop/src/firebase.ts')).toBeNull();
  expect(load.call(context, '/workspace/app/src/components/admin/AdminMailing.tsx')).toBeNull();
});
