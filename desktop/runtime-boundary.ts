import path from 'node:path';
import type { Plugin } from 'vite';

/** A successful build must not hide a second browser Auth/App Check runtime. */
export function desktopRuntimeBoundary(desktopRoot: string): Plugin {
  const forbidden = new Set([
    path.resolve(desktopRoot, '../app/src/firebase.ts'),
    path.resolve(desktopRoot, '../app/src/context/AppContext.tsx'),
  ]);
  return {
    name: 'desktop-runtime-boundary',
    enforce: 'pre',
    load(id) {
      if (forbidden.has(id.split('?')[0])) {
        this.error(`Desktop imported web-only runtime ${id}. Shared components must use @runtime/firebase and @runtime/app-context.`);
      }
      return null;
    },
  };
}
