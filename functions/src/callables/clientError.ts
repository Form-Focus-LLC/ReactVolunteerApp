import { onCall } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { clientIp } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import {
  sanitizeTelemetryExtras,
  sanitizeTelemetryText,
  sanitizeTelemetryUrl,
  sanitizeText,
} from '../shared';

export const logClientError = onCall(callableOptions, async (request) => {
  const uid = request.auth?.uid ?? null;
  const key = uid ? `clientError:${uid}` : `clientError:${clientIp(request)}`;
  await enforceRateLimit({ key, max: 60, windowSeconds: 3600 });

  await db.collection('errorLogs').add({
    context: sanitizeText(request.data?.context).slice(0, 100) || 'unknown',
    message: sanitizeTelemetryText(request.data?.message || 'Unknown error', 1000),
    stack: sanitizeTelemetryText(request.data?.stack, 4000),
    url: sanitizeTelemetryUrl(request.data?.url),
    userAgent: String(request.data?.userAgent || '').slice(0, 500),
    uid,
    extra: sanitizeTelemetryExtras(request.data?.extra),
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});
