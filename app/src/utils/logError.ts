import { alreadyReported, clientDiagnostics } from './diagnosticContext';
import {
  sanitizeTelemetryExtras,
  sanitizeTelemetryText,
  sanitizeTelemetryUrl,
} from '@watershed/shared/src/telemetry';

// Never throw from the logger — it must be safe to call from anywhere,
// including error handlers and the error boundary.
export async function logError(error, context = 'unknown', extra = {}) {
  if (alreadyReported(error)) return;
  // Always log to console first so you see it locally even if Firestore write fails
  console.error(`[${context}]`, error);

  try {
    const { logClientErrorFn } = await import('../libs/callables');
    await logClientErrorFn({
      context: String(context).slice(0, 100),
      message: sanitizeTelemetryText(error?.message || error || 'Unknown error', 1000),
      stack:   sanitizeTelemetryText(error?.stack || '', 8000),
      url:     sanitizeTelemetryUrl(typeof window !== 'undefined' ? window.location.href : ''),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      extra: sanitizeTelemetryExtras(extra),
      diagnostics: clientDiagnostics(error, context, extra),
    });
  } catch (e) {
    console.warn('Failed to log error remotely', e);
  }
}
