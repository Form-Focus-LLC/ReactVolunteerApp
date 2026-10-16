import { createHash } from 'node:crypto';
import { getMessaging } from 'firebase-admin/messaging';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { db } from './firebaseAdmin';
import { emailConfigRef } from './mailer';
import {
  sanitizeNotificationPreferences,
  type NotificationMessage,
  type NotificationPreferences,
  type NotificationTopic,
} from '../shared';

// Collections. All are server-only; Firestore rules deny every client.
//   notificationSettings/{uid}: the member's per-topic push/digest choices.
//   notificationTokens/{sha256(token)}: one browser/device push registration.
//   notificationDigestItems/{id}: queued lines for tonight's digest email.
//   notificationDispatches/{key}: marks an activity as already announced.
export const SETTINGS = 'notificationSettings';
export const TOKENS = 'notificationTokens';
export const DIGEST_ITEMS = 'notificationDigestItems';
const DISPATCHES = 'notificationDispatches';

const DAY_MS = 24 * 60 * 60 * 1000;
const DIGEST_ITEM_TTL_DAYS = 3;
const DISPATCH_TTL_DAYS = 30;

export const pushTokenId = (token: string) => createHash('sha256').update(token).digest('hex');

export function storedPreferences(data: FirebaseFirestore.DocumentData | undefined): NotificationPreferences {
  return sanitizeNotificationPreferences(data);
}

/**
 * Claims an activity so retried or repeated trigger deliveries (a post that is
 * re-approved, for example) never announce it twice.
 */
export async function claimDispatch(key: string): Promise<boolean> {
  const id = key.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 300);
  try {
    await db.collection(DISPATCHES).doc(id).create({
      createdAt: FieldValue.serverTimestamp(),
      expireAt: Timestamp.fromMillis(Date.now() + DISPATCH_TTL_DAYS * DAY_MS),
    });
    return true;
  } catch (error) {
    if ((error as { code?: unknown })?.code === 6) return false; // ALREADY_EXISTS
    throw error;
  }
}

export async function preferencesFor(uids: string[]): Promise<Map<string, NotificationPreferences>> {
  const result = new Map<string, NotificationPreferences>();
  const unique = [...new Set(uids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) {
    const refs = unique.slice(i, i + 100).map(uid => db.collection(SETTINGS).doc(uid));
    for (const snap of await db.getAll(...refs)) {
      if (snap.exists) result.set(snap.id, storedPreferences(snap.data()));
    }
  }
  return result;
}

/** Everyone who opted into a topic on either channel. */
export async function subscribersFor(topic: NotificationTopic): Promise<Map<string, NotificationPreferences>> {
  const [push, digest] = await Promise.all([
    db.collection(SETTINGS).where(`${topic}.push`, '==', true).get(),
    db.collection(SETTINGS).where(`${topic}.digest`, '==', true).get(),
  ]);
  const result = new Map<string, NotificationPreferences>();
  for (const snap of [...push.docs, ...digest.docs]) result.set(snap.id, storedPreferences(snap.data()));
  return result;
}

const UNREGISTERED_TOKEN_ERRORS = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export async function sendPush(uids: string[], message: NotificationMessage): Promise<number> {
  const tokens: Array<{ ref: FirebaseFirestore.DocumentReference; token: string }> = [];
  for (let i = 0; i < uids.length; i += 30) {
    const snap = await db.collection(TOKENS).where('uid', 'in', uids.slice(i, i + 30)).get();
    for (const doc of snap.docs) {
      const token = doc.data().token;
      if (typeof token === 'string') tokens.push({ ref: doc.ref, token });
    }
  }
  let delivered = 0;
  for (let i = 0; i < tokens.length; i += 500) {
    const chunk = tokens.slice(i, i + 500);
    // Data-only messages: the site's service worker renders every notification,
    // so wording, icon and click target are identical on every browser.
    const response = await getMessaging().sendEachForMulticast({
      tokens: chunk.map(entry => entry.token),
      data: { title: message.title, body: message.body, link: message.link, topic: message.topic },
      webpush: { headers: { TTL: String(DAY_MS / 1000), Urgency: 'normal' } },
    });
    delivered += response.successCount;
    const stale = response.responses
      .map((result, index) => (!result.success && UNREGISTERED_TOKEN_ERRORS.has(result.error?.code || '') ? chunk[index].ref : null))
      .filter((ref): ref is FirebaseFirestore.DocumentReference => !!ref);
    if (stale.length) {
      const batch = db.batch();
      stale.forEach(ref => batch.delete(ref));
      await batch.commit();
    }
  }
  return delivered;
}

export async function queueDigest(uids: string[], message: NotificationMessage): Promise<void> {
  for (let i = 0; i < uids.length; i += 400) {
    const batch = db.batch();
    for (const uid of uids.slice(i, i + 400)) {
      batch.set(db.collection(DIGEST_ITEMS).doc(), {
        uid,
        topic: message.topic,
        title: message.title,
        body: message.body,
        link: message.link,
        createdAt: FieldValue.serverTimestamp(),
        expireAt: Timestamp.fromMillis(Date.now() + DIGEST_ITEM_TTL_DAYS * DAY_MS),
      });
    }
    await batch.commit();
  }
}

/** Sends a message to each member on the channels they chose for its topic. */
export async function deliver(
  message: NotificationMessage,
  recipients: Map<string, NotificationPreferences>,
  exclude: Array<string | null | undefined> = [],
): Promise<void> {
  const skipped = new Set(exclude.filter(Boolean));
  const pushUids: string[] = [];
  const digestUids: string[] = [];
  for (const [uid, preferences] of recipients) {
    if (skipped.has(uid)) continue;
    if (preferences[message.topic].push) pushUids.push(uid);
    if (preferences[message.topic].digest) digestUids.push(uid);
  }
  // Nothing is queued while administrators have the digest switched off.
  const digestOn = digestUids.length > 0 && (await emailConfigRef().get()).data()?.digestEnabled === true;
  const [pushed] = await Promise.all([
    pushUids.length ? sendPush(pushUids, message) : Promise.resolve(0),
    digestOn ? queueDigest(digestUids, message) : Promise.resolve(),
  ]);
  logger.info('Notification delivered', {
    topic: message.topic, pushRecipients: pushUids.length, pushDelivered: pushed, digestQueued: digestOn ? digestUids.length : 0,
  });
}
