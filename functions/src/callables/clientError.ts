import { onCall } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { clientIp } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import { sanitizeText } from '../shared';

function boundedJson(value: unknown): unknown {
  try {
    const json = JSON.stringify(value ?? {});
    return JSON.parse(json.slice(0, 4000));
  } catch {
    return {};
  }
}

export const logClientError = onCall(callableOptions, async (request) => {
  const uid = request.auth?.uid ?? null;
  const key = uid ? `clientError:${uid}` : `clientError:${clientIp(request)}`;
  await enforceRateLimit({ key, max: 60, windowSeconds: 3600 });

  await db.collection('errorLogs').add({
    context: sanitizeText(request.data?.context).slice(0, 100) || 'unknown',
    message: String(request.data?.message || 'Unknown error').slice(0, 1000),
    stack: String(request.data?.stack || '').slice(0, 4000),
    url: String(request.data?.url || '').slice(0, 1000),
    userAgent: String(request.data?.userAgent || '').slice(0, 500),
    uid,
    extra: boundedJson(request.data?.extra),
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});
