import { sanitizeText } from './sanitize';

const SAFE_EXTRA_KEYS = new Set([
  'feature', 'operation', 'source', 'stage', 'status', 'revision', 'count', 'size',
  'durationMs', 'retryable', 'definite', 'statusCode', 'providerOperation',
  'eventId', 'postId', 'replyId', 'docId', 'documentId', 'pollId', 'groupId', 'componentStack',
]);

export function sanitizeTelemetryUrl(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return `${url.origin}${url.pathname}`.slice(0, 500);
  } catch {
    return '';
  }
}

export function sanitizeTelemetryText(value: unknown, maxLength: number): string {
  const input = String(value || '');
  return input
    .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, url => {
      return sanitizeTelemetryUrl(url) || '[redacted-url]';
    })
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[redacted-private-key]')
    .replace(/\b(access_token|refresh_token|id_token|token|api[-_]?key|authorization|password|client_secret|private_key|secret)(["']?\s*[:=]\s*["']?)([^\s&,}"']+)/gi, '$1$2[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted-jwt]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]')
    .slice(0, maxLength);
}

export function sanitizeTelemetryExtras(value: unknown): Record<string, string | number | boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!SAFE_EXTRA_KEYS.has(key)) continue;
    if (typeof raw === 'string') safe[key] = sanitizeTelemetryText(sanitizeText(raw), key === 'componentStack' ? 4000 : 200);
    else if (typeof raw === 'number' && Number.isFinite(raw)) safe[key] = raw;
    else if (typeof raw === 'boolean') safe[key] = raw;
  }
  return safe;
}

export type DiagnosticBreadcrumb = {
  at: string; category: string; action: string; status: string; route: string; durationMs: number;
};
export type DiagnosticError = { name: string; code: string; message: string; stack: string };
export type ErrorDiagnostics = {
  operation: string; source: string; correlationId: string; service: string; revision: string;
  online: boolean | null; visibility: string; error: DiagnosticError;
  causes: DiagnosticError[]; breadcrumbs: DiagnosticBreadcrumb[];
};
function diagnosticError(value: any): DiagnosticError {
  return {
    name: sanitizeTelemetryText(value?.name, 80), code: sanitizeTelemetryText(value?.code, 100),
    message: sanitizeTelemetryText(value?.message ?? (typeof value === 'string' ? value : ''), 1000),
    stack: sanitizeTelemetryText(value?.stack, 8000),
  };
}
/** Allowlisted shape, bounded again by the server. Never serialize Error.details,
 * request bodies, headers, form values, recipient lists, or provider responses. */
export function sanitizeErrorDiagnostics(value: any): ErrorDiagnostics {
  const clean = (key: string, length = 200) => sanitizeTelemetryText(value?.[key], length);
  return {
    operation: clean('operation'), source: clean('source'), correlationId: clean('correlationId', 80),
    service: clean('service'), revision: clean('revision'),
    online: typeof value?.online === 'boolean' ? value.online : null, visibility: clean('visibility', 20),
    error: diagnosticError(value?.error),
    causes: (Array.isArray(value?.causes) ? value.causes : []).slice(0, 3).map(diagnosticError),
    breadcrumbs: (Array.isArray(value?.breadcrumbs) ? value.breadcrumbs : []).slice(-20).map((b: any) => ({
      at: sanitizeTelemetryText(b?.at, 40), category: sanitizeTelemetryText(b?.category, 40),
      action: sanitizeTelemetryText(b?.action, 120), status: sanitizeTelemetryText(b?.status, 30),
      route: sanitizeTelemetryUrl(b?.route),
      durationMs: typeof b?.durationMs === 'number' && Number.isFinite(b.durationMs) ? Math.max(0, Math.min(b.durationMs, 3600000)) : 0,
    })),
  };
}
export function errorDiagnostics(error: unknown, context: Partial<ErrorDiagnostics> = {}): ErrorDiagnostics {
  const causes: unknown[] = [], seen = new Set<unknown>([error]);
  let cause = (error as any)?.cause;
  while (cause && !seen.has(cause) && causes.length < 3) {
    seen.add(cause); causes.push(cause); cause = (cause as any)?.cause;
  }
  // Batch cleanup APIs often return rejected results rather than one thrown
  // cause. Keep a bounded sample instead of reducing them to a failure count.
  if (Array.isArray((error as any)?.errors)) for (const item of (error as any).errors) {
    if (causes.length >= 3) break;
    if (!seen.has(item)) { seen.add(item); causes.push(item); }
  }
  return sanitizeErrorDiagnostics({ ...context, error, causes });
}
