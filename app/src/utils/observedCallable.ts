import { httpsCallable } from 'firebase/functions';
import { addBreadcrumb, noteErrorOperation } from './diagnosticContext';

// A transport failure must be recorded even when a UI catch only shows a toast.
// Do not observe the logger itself: that would recursively report outages.
export const observedCallable: typeof httpsCallable = ((functions, name, options) => {
  const original = httpsCallable(functions, name, options);
  if (name === 'logClientError') return original;
  return Object.assign(async (data: unknown) => {
    const start = Date.now();
    addBreadcrumb('callable', name, 'started');
    try {
      const response = await original(data);
      addBreadcrumb('callable', name, 'succeeded', Date.now() - start);
      return response;
    } catch (error) {
      addBreadcrumb('callable', name, 'failed', Date.now() - start);
      noteErrorOperation(error, name, 'app/src/libs/callables.ts');
      void import('./logError').then(({ logError }) => logError(error, `callable:${name}`, { source: 'app/src/utils/observedCallable.ts' })).catch(() => {});
      throw error;
    }
  }, original);
}) as typeof httpsCallable;
