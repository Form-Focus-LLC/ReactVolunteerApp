import { onCall } from 'firebase-functions/v2/https';
import { createHash } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { clientIp } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import {
  sanitizeTelemetryExtras,
  sanitizeTelemetryText,
  sanitizeTelemetryUrl,
  sanitizeText,
  clientErrorTags,
} from '../shared';

const ERROR_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const ERROR_DEDUP_WINDOW_MS = 15 * 60 * 1000;

export const logClientError = onCall(callableOptions, async (request) => {
  const uid = request.auth?.uid ?? null;
  const caller = uid || clientIp(request);
  const key = `clientError:${caller}`;
  await Promise.all([
    enforceRateLimit({ key, max: 20, windowSeconds: 3600 }),
    enforceRateLimit({ key: 'clientErrorGlobal', max: 500, windowSeconds: 3600 }),
  ]);

  const context = sanitizeText(request.data?.context).slice(0, 100) || 'unknown';
  const token = request.auth?.token;
  const surface = token?.desktop_admin_mfa === true ? 'desktop' : 'web';
  const message = sanitizeTelemetryText(request.data?.message || 'Unknown error', 1000);
  const stack = sanitizeTelemetryText(request.data?.stack, 4000);
  const url = sanitizeTelemetryUrl(request.data?.url);
  const now = Date.now();
  const bucket = Math.floor(now / ERROR_DEDUP_WINDOW_MS);
  const id = createHash('sha256')
    .update(JSON.stringify([caller, surface, context, message, stack.slice(0, 500), bucket]))
    .digest('hex');
  const ref = db.collection('errorLogs').doc(id);
  const record = {
    type: 'error',
    context,
    message,
    stack,
    url,
    userAgent: String(request.data?.userAgent || '').slice(0, 500),
    uid,
    actorUid: uid,
    actorEmail: sanitizeText(token?.email).slice(0, 320),
    actorName: sanitizeText(token?.name).slice(0, 120),
    surface,
    tags: [...clientErrorTags(context), surface],
    extra: sanitizeTelemetryExtras(request.data?.extra),
    expireAt: Timestamp.fromMillis(now + ERROR_RETENTION_MS),
  };
  await db.runTransaction(async tx => {
    const existing = await tx.get(ref);
    if (existing.exists) {
      tx.update(ref, {
        count: FieldValue.increment(1),
        lastSeenAt: FieldValue.serverTimestamp(),
        expireAt: record.expireAt,
      });
    } else {
      tx.create(ref, {
        ...record,
        count: 1,
        createdAt: FieldValue.serverTimestamp(),
        lastSeenAt: FieldValue.serverTimestamp(),
      });
    }
  });
  return { ok: true };
});
