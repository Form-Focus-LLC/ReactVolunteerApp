import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions/v2';
import { Timestamp } from 'firebase-admin/firestore';
import { runtimeConfig } from '../generatedConfig';
import { runtimeIdentity } from '../lib/runtimeIdentity';
import { adminAuth, db } from '../lib/firebaseAdmin';
import {
  claimDispatch, deliver, preferencesFor, subscribersFor, DIGEST_ITEMS,
} from '../lib/notify';
import {
  appPassword, createMailer, gmailAppPassword, loadEmailConfig, recordDigestRun,
} from '../lib/mailer';
import {
  addedReplies, buildDigestEmail, eventMessage, forumAuthorKey, forumPostMessage, forumReplyMessage,
  replyRecipients, DIGEST_SCHEDULE, DIGEST_TIME_ZONE, NOTIFICATION_TOPICS,
  type DigestItem, type NotificationTopic,
} from '../shared';

const triggerOptions = { region: runtimeConfig.region, serviceAccount: runtimeIdentity.notify };

// Gmail limits consumer accounts to roughly 500 recipients a day.
const MAX_DIGEST_EMAILS_PER_RUN = 400;
const STALE_DIGEST_ITEM_MS = 3 * 24 * 60 * 60 * 1000;

type ForumReply = { id: string; authorId?: string; author?: string; text?: string };

/** Real account ids for anonymous posts/replies, keyed by forumAuthorKey. */
async function anonymousAuthors(postId: string): Promise<Map<string, string>> {
  const snap = await db.collection('forumAuthors').where('postId', '==', postId).get();
  const identities = new Map<string, string>();
  for (const doc of snap.docs) {
    const { replyId, authorId } = doc.data();
    if (typeof authorId === 'string') identities.set(forumAuthorKey(postId, typeof replyId === 'string' ? replyId : ''), authorId);
  }
  return identities;
}

// Fires on every forum write (votes included) but returns early unless a post
// was just approved or an approved post gained replies. Pending replies live
// outside the post until an admin approves them, so they announce on approval.
export const notifyForumActivity = onDocumentWritten(
  { ...triggerOptions, document: 'forumPosts/{postId}' },
  async (event) => {
    const before = event.data?.before;
    const after = event.data?.after;
    if (!after?.exists) return;
    const post = after.data() ?? {};
    if (post.status !== 'approved') return;

    const postId = event.params.postId;
    const wasApproved = before?.exists === true && before.data()?.status === 'approved';
    const newReplies = wasApproved ? addedReplies<ForumReply>(before?.data()?.replies, post.replies) : [];
    if (wasApproved && !newReplies.length) return;

    const needsIdentities = post.anonymous === true
      || (Array.isArray(post.replies) && post.replies.some((reply: { anonymous?: unknown }) => reply?.anonymous === true));
    const identities = needsIdentities ? await anonymousAuthors(postId) : new Map<string, string>();
    const postAuthorId: string | undefined = post.authorId || identities.get(forumAuthorKey(postId));

    if (!wasApproved) {
      if (!await claimDispatch(`post_${postId}`)) return;
      await deliver(forumPostMessage(postId, post.title, post.author), await subscribersFor('forumPosts'), [postAuthorId]);
      return;
    }

    const replies: ForumReply[] = Array.isArray(post.replies) ? post.replies : [];
    const authorOf = (reply: ForumReply) => reply?.authorId || identities.get(forumAuthorKey(postId, reply?.id));
    for (const reply of newReplies) {
      if (!await claimDispatch(`reply_${postId}_${reply.id}`)) continue;
      const earlier = replies.slice(0, Math.max(0, replies.findIndex(r => r?.id === reply.id))).map(authorOf);
      const recipients = replyRecipients([postAuthorId, ...earlier], authorOf(reply));
      if (!recipients.length) continue;
      await deliver(forumReplyMessage(postId, post.title, reply.author, reply.text), await preferencesFor(recipients));
    }
  },
);

export const notifyNewEvent = onDocumentCreated(
  { ...triggerOptions, document: 'events/{eventId}' },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    const eventId = event.params.eventId;
    if (!await claimDispatch(`event_${eventId}`)) return;
    await deliver(eventMessage(eventId, data), await subscribersFor('events'));
  },
);

async function deleteRefs(refs: FirebaseFirestore.DocumentReference[]): Promise<void> {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
    await batch.commit();
  }
}

export async function runDailyDigest(): Promise<{ status: string; sent: number; failed: number }> {
  const stale = await db.collection(DIGEST_ITEMS)
    .where('createdAt', '<', Timestamp.fromMillis(Date.now() - STALE_DIGEST_ITEM_MS)).limit(2000).get();
  await deleteRefs(stale.docs.map(doc => doc.ref));

  const config = await loadEmailConfig();
  if (!config.digestEnabled || !config.senderAddress) return { status: 'skipped: digest is turned off', sent: 0, failed: 0 };
  const password = appPassword();
  if (!password) return { status: 'skipped: the Gmail app password is not set', sent: 0, failed: 0 };

  const queued = await db.collection(DIGEST_ITEMS)
    .where('createdAt', '<=', Timestamp.now()).orderBy('createdAt').limit(5000).get();
  const byMember = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
  for (const doc of queued.docs) {
    const uid = doc.data().uid;
    if (typeof uid !== 'string') continue;
    byMember.set(uid, [...(byMember.get(uid) ?? []), doc]);
  }
  if (!byMember.size) return { status: 'nothing to send', sent: 0, failed: 0 };

  const preferences = await preferencesFor([...byMember.keys()]);
  const mailer = createMailer(config, password);
  let sent = 0;
  let failed = 0;
  let deferred = 0;
  for (const [uid, docs] of byMember) {
    if (sent >= MAX_DIGEST_EMAILS_PER_RUN) { deferred++; continue; }
    // Re-check the member's current choices: they may have turned a topic off since it was queued.
    const items: DigestItem[] = docs.map(doc => doc.data()).filter(item => (
      (NOTIFICATION_TOPICS as readonly string[]).includes(item.topic)
      && preferences.get(uid)?.[item.topic as NotificationTopic].digest === true
    )).map(item => ({ topic: item.topic, title: String(item.title), body: String(item.body), link: String(item.link) }));
    const refs = docs.map(doc => doc.ref);
    if (!items.length) { await deleteRefs(refs); continue; }

    const user = await adminAuth.getUser(uid).catch((error) => {
      if (error?.code === 'auth/user-not-found') return null;
      throw error;
    });
    if (!user || user.disabled || !user.email || !user.emailVerified) { await deleteRefs(refs); continue; }

    try {
      await mailer.send(user.email, buildDigestEmail(items));
      sent++;
      await deleteRefs(refs);
    } catch (error) {
      failed++;
      logger.error('Digest email failed', { uid, code: (error as { code?: unknown })?.code ?? null });
      if ((error as { code?: unknown })?.code === 'EAUTH') break; // Every send would fail the same way.
    }
  }
  const status = failed ? 'completed with failures' : deferred ? `sent; ${deferred} held for tomorrow (daily limit)` : 'sent';
  return { status, sent, failed };
}

export const sendDailyDigest = onSchedule(
  {
    ...triggerOptions,
    schedule: DIGEST_SCHEDULE,
    timeZone: DIGEST_TIME_ZONE,
    secrets: [gmailAppPassword],
    timeoutSeconds: 540,
    retryCount: 0,
  },
  async () => {
    const result = await runDailyDigest();
    await recordDigestRun(result.status, result.sent, result.failed);
    logger.info('Daily digest finished', result);
  },
);
