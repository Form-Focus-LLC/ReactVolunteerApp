import { observedOnCall } from '../lib/operationalError';
import { createHash } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { callableOptions } from '../lib/options';
import { runtimeIdentity } from '../lib/runtimeIdentity';
import { requireAdmin } from '../lib/guards';
import { db } from '../lib/firebaseAdmin';
import { enforceRateLimit } from '../lib/rateLimiter';
import { mailingIds } from '../lib/mailingContacts';
import { sanitizeEmail } from '../shared';
import { isDeliveryEvent } from '../../../shared/src/mailingPolicy';
import { BrevoFailure, newsletterSecrets, readRecipientEvents } from '../lib/brevoCampaigns';

export const getMailingContactHistory = observedOnCall('getMailingContactHistory', 'functions/src/callables/mailingHistory.ts', { ...callableOptions, serviceAccount: runtimeIdentity.notify, secrets: newsletterSecrets, timeoutSeconds: 60 }, async request => {
  const { uid } = requireAdmin(request);
  const [id] = mailingIds([request.data?.id]);
  await enforceRateLimit({ key: `mailingHistory:${uid}`, max: 60, windowSeconds: 3600 });
  const ref = db.collection('mailingList').doc(id);
  const contact = (await ref.get()).data();
  if (!contact || contact.status === 'deleting') throw new HttpsError('not-found', 'Mailing contact not found.');
  const email = sanitizeEmail(contact.email);
  if (!email) throw new HttpsError('failed-precondition', 'This contact has no valid email address.');
  const refresh = request.data?.refresh;
  if (refresh) {
    const [messageId] = mailingIds([refresh.id]);
    const collection = refresh.source === 'newsletterTestAttempts' ? 'newsletterTestAttempts'
      : refresh.source === 'emailSchedules' ? 'emailSchedules' : null;
    if (!collection) throw new HttpsError('invalid-argument', 'Invalid message source.');
    const record = (await db.collection(collection).doc(messageId).get()).data();
    if (!record || sanitizeEmail(record.to) !== email) throw new HttpsError('permission-denied', 'This message does not belong to this contact.');
    let report;
    try { report = await readRecipientEvents(email, record.providerMessageId, record.campaignId); }
    catch (error) { throw Object.assign(new HttpsError('unavailable', error instanceof BrevoFailure ? error.message : 'Could not refresh Brevo delivery history.'), { cause: error }); }
    const key = createHash('sha256').update(`${collection}/${messageId}`).digest('hex');
    await db.runTransaction(async tx => {
      const fresh = await tx.get(ref);
      const target = ref.collection('emailHistory').doc(key);
      const previous = (await tx.get(target)).data();
      if (!fresh.exists || fresh.data()?.status === 'deleting' || sanitizeEmail(fresh.data()?.email) !== email) throw new HttpsError('aborted', 'Contact changed. Reload history.');
      const merged = new Map<string, { status: string; at: string }>();
      for (const item of [...(previous?.events || []), ...report.events]) if (isDeliveryEvent(item.status)) merged.set(`${item.at}:${item.status}`, item);
      const all = [...merged.values()].sort((a, b) => b.at.localeCompare(a.at));
      tx.set(target, { source: collection, messageId, events: all.slice(0, 200), limited: report.limited || all.length > 200 || previous?.limited === true, checkedAt: new Date().toISOString() });
    });
  }
  const [tests, schedules, cached] = await Promise.all([
    db.collection('newsletterTestAttempts').where('to', '==', email).limit(101).get(),
    db.collection('emailSchedules').where('to', '==', email).limit(101).get(),
    ref.collection('emailHistory').limit(201).get(),
  ]);
  const cache = new Map(cached.docs.map(doc => { const data = doc.data(); return [`${data.source}/${data.messageId}`, data]; }));
  const messages = [tests, schedules].flatMap(snapshot => snapshot.docs.slice(0, 100).map(doc => {
    const data = doc.data(), source = doc.ref.parent.id;
    const report = cache.get(`${source}/${doc.id}`);
    return { id: doc.id, source, subject: data.subject || (data.kind === 'event-reminder' ? 'Event reminder' : 'Newsletter test (legacy subject unavailable)'),
      at: data.at || data.scheduledFor || data.createdAt || '', status: data.status, message: data.message || '',
      campaignId: data.campaignId || null, providerMessageId: data.providerMessageId || null,
      events: (report?.events || []).filter((event: { status: unknown }) => isDeliveryEvent(event.status)), checkedAt: report?.checkedAt || null, limited: report?.limited || false };
  })).sort((a, b) => b.at.localeCompare(a.at));
  return { messages, truncated: tests.size > 100 || schedules.size > 100 || cached.size > 200,
    note: 'This backend’s recorded newsletter tests and scheduled emails only. Provider refresh covers available delivery reports from the last 90 days; missing events do not prove non-delivery. Open and click analytics are not collected here.' };
});
