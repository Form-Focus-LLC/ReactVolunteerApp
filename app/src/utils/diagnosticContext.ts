import { errorDiagnostics, sanitizeTelemetryUrl, type DiagnosticBreadcrumb } from '@watershed/shared/src/telemetry';

const breadcrumbs: DiagnosticBreadcrumb[] = [];
const operations = new WeakMap<object, { operation: string; source: string }>();
const reported = new WeakSet<object>();
const correlationId = globalThis.crypto?.randomUUID?.() || `session-${Date.now()}`;
export function addBreadcrumb(category: string, action: string, status = '', durationMs = 0) {
  breadcrumbs.push({ at: new Date().toISOString(), category, action, status, durationMs,
    route: sanitizeTelemetryUrl(typeof location === 'undefined' ? '' : location.href) });
  if (breadcrumbs.length > 20) breadcrumbs.shift();
}
export function noteErrorOperation(error: unknown, operation: string, source: string) {
  if (error && typeof error === 'object') operations.set(error, { operation, source });
}
export function clientDiagnostics(error: unknown, context: string, extra: Record<string, unknown>) {
  const operation = error && typeof error === 'object' ? operations.get(error) : null;
  return errorDiagnostics(error, {
    operation: operation?.operation || String(extra.operation || context),
    source: String(extra.source || operation?.source || ''), correlationId,
    service: 'browser', revision: import.meta.env.VITE_BUILD_SHA || import.meta.env.MODE,
    online: typeof navigator === 'undefined' ? null : navigator.onLine,
    visibility: typeof document === 'undefined' ? '' : document.visibilityState,
    breadcrumbs: [...breadcrumbs],
  });
}
export function alreadyReported(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const chain = [error];
  let cause = (error as any).cause;
  while (cause && typeof cause === 'object' && !chain.includes(cause) && chain.length < 4) { chain.push(cause); cause = cause.cause; }
  const seen = chain.some(item => reported.has(item)); chain.forEach(item => reported.add(item)); return seen;
}

/** No text, input values or DOM snapshots. Operations are explicit source-owned
 * labels; callables add their own start/success/failure trail automatically. */
export function installDiagnosticContext() {
  const click = (event: Event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-log-action]') : null;
    const action = target?.getAttribute('data-log-action');
    if (action) addBreadcrumb('interaction', action);
  };
  const navigation = () => addBreadcrumb('navigation', 'route.change');
  document.addEventListener('click', click, true);
  window.addEventListener('popstate', navigation);
  addBreadcrumb('navigation', 'app.start');
  return () => { document.removeEventListener('click', click, true); window.removeEventListener('popstate', navigation); };
}
