import type { CallableRequest } from 'firebase-functions/v2/https';
import { db } from './firebaseAdmin';
import { sanitizeLogActorName, sanitizeText, sanitizeUserName } from '../shared';

type Auth = CallableRequest['auth'];
export type LogActor = { actorUid: string; actorName: string; actorEmail: string; actorIsAdmin: boolean };
const cached = new WeakMap<object, Promise<LogActor>>();

/** Only verified Auth and its UID-linked server profile supply identity. A
 * submitted actor/name/role is never accepted. Snapshot at the event's time. */
export function resolveLogActor(auth: Auth): Promise<LogActor> {
  if (!auth) return Promise.resolve({ actorUid: '', actorName: '', actorEmail: '', actorIsAdmin: false });
  const existing = cached.get(auth);
  if (existing) return existing;
  const result = (async () => {
    const email = sanitizeText(auth.token.email).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 320);
    const fallback: LogActor = { actorUid: auth.uid, actorEmail: email, actorIsAdmin: auth.token.admin === true,
      actorName: sanitizeLogActorName(auth.token.name) || sanitizeLogActorName(email.split('@')[0]) };
    if (auth.uid.includes('/')) return fallback;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const profile = await Promise.race([
        db.doc(`users/${auth.uid}`).get().then(doc => doc.data()),
        new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 750); }),
      ]);
      const username = sanitizeUserName(profile?.userName);
      return { ...fallback, actorName: username ? `@${username}` : sanitizeLogActorName(profile?.name) || fallback.actorName };
    } catch { return fallback; } // Identity lookup must never break or recursively log an operation.
    finally { if (timer) clearTimeout(timer); }
  })();
  cached.set(auth, result);
  return result;
}
