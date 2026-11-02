import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { logger } from 'firebase-functions';
import { HttpsError, onCall, type CallableRequest, type CallableOptions } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { db } from './firebaseAdmin';
import { resolveLogActor } from './logActor';
import { clientErrorTags, errorDiagnostics, sanitizeTelemetryExtras, sanitizeTelemetryText } from '../shared';

type Scope = { operation: string; source: string; correlationId: string; uid: string | null; auth?: CallableRequest['auth']; reported: WeakSet<object>; startedAt: string };
const scope = new AsyncLocalStorage<Scope>();

export function observedTask<T extends any[], R>(name: string, source: string, handler: (...args: T) => Promise<R>) {
  return (...args: T) => scope.run({ operation: name, source, correlationId: randomUUID(), uid: null, reported: new WeakSet(), startedAt: new Date().toISOString() }, async () => {
    try { return await handler(...args); }
    catch (error) { await reportOperationalError(error, name); throw error; }
  });
}

/** Best effort persistence must never replace an operation's original failure. */
export async function reportOperationalError(error: unknown, context: string, extra: Record<string, unknown> = {}) {
  const current = scope.getStore();
  const chain: object[] = [];
  let item = error;
  while (item && typeof item === 'object' && !chain.includes(item) && chain.length < 4) { chain.push(item); item = (item as any).cause; }
  if (chain.some(item => current?.reported.has(item))) return;
  chain.forEach(item => current?.reported.add(item));
  const diagnostics = errorDiagnostics(error, {
    operation: String(extra.operation || current?.operation || context),
    source: String(extra.source || current?.source || ''), correlationId: current?.correlationId || randomUUID(),
    service: process.env.K_SERVICE || 'functions', revision: process.env.K_REVISION || '',
    breadcrumbs: [
      ...(current ? [{ at: current.startedAt, category: 'server', action: current.operation, status: 'started', route: '', durationMs: 0 }] : []),
      { at: new Date().toISOString(), category: 'server', action: String(extra.stage || context), status: 'failed', route: '', durationMs: current ? Date.now() - Date.parse(current.startedAt) : 0 },
    ],
  });
  const safeExtra = sanitizeTelemetryExtras({ ...extra,
    statusCode: (error as any)?.statusCode, definite: (error as any)?.definite,
    providerOperation: (error as any)?.providerOperation });
  const message = diagnostics.error.message || 'Unknown operational failure';
  logger.error(message, { operationalFailure: true, newsletterDeliveryFailure: context.startsWith('newsletter.'), context, diagnostics, extra: safeExtra });
  try {
    const actor = await resolveLogActor(current?.auth);
    const write = db.collection('errorLogs').add({
      type: 'error', context, message, stack: diagnostics.error.stack, diagnostics,
      extra: safeExtra, surface: 'server', status: 'failed', uid: current?.uid || null,
      ...actor, tags: [...clientErrorTags(context), 'server'], count: 1,
      createdAt: FieldValue.serverTimestamp(), lastSeenAt: FieldValue.serverTimestamp(),
      expireAt: Timestamp.fromMillis(Date.now() + 90 * 86400000),
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([write, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Diagnostic write timed out')), 2000); })]);
    } finally { if (timer) clearTimeout(timer); }
  } catch (loggingError) {
    logger.warn('Operational diagnostic persistence failed; original event remains in Cloud Logging.', {
      context, correlationId: diagnostics.correlationId,
      code: sanitizeTelemetryText((loggingError as any)?.code, 100),
    });
  }
}

/** Keeps Firebase endpoint metadata/guards intact. Validation and authorization
 * denials are expected outcomes; client telemetry records those when relevant.
 * Unexpected failures retain the server stack even if the SDK returns INTERNAL. */
export function observedOnCall<T = any, R = any>(name: string, source: string, options: CallableOptions<T>, handler: (request: CallableRequest<T>) => R | Promise<R>) {
  return onCall(options, request => scope.run({
    operation: name, source, correlationId: randomUUID(),
    uid: request.auth?.uid || null, auth: request.auth, reported: new WeakSet(), startedAt: new Date().toISOString(),
  }, async () => {
    try { return await handler(request); }
    catch (error) {
      const code = (error as any)?.code;
      if (!(error instanceof HttpsError) || ['internal', 'unavailable', 'unknown', 'data-loss', 'deadline-exceeded'].includes(code)) {
        await reportOperationalError(error, name);
      }
      throw error;
    }
  }));
}
