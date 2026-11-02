import { HttpsError } from 'firebase-functions/v2/https';
import { FieldPath } from 'firebase-admin/firestore';
import { db } from './firebaseAdmin';
import { newsletterContent } from './brevoCampaigns';

// Called only after the existing newsletter callable has checked MFA admin access.
export async function readNewsletterHistory(input: { view: string; kind?: unknown; id?: unknown; cursor?: unknown }) {
  if (input.kind !== 'newsletters' && input.kind !== 'tests') throw new HttpsError('invalid-argument', 'Choose newsletter or test history.');
  const collection = db.collection(input.kind === 'tests' ? 'newsletterTestAttempts' : 'newsletterSendAttempts');
  const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
  function summary(id: string, data: FirebaseFirestore.DocumentData) {
    return { id, kind: input.kind, subject: data.content?.subject || data.subject || `Newsletter · revision ${data.revision || 0}`,
      revision: data.revision || 0, at: typeof data.at === 'string' ? data.at : null,
      status: data.status || 'unknown', campaignId: data.campaignId || null, count: data.count || 0,
      to: input.kind === 'tests' ? data.to || '' : '', message: data.message || '', hasSnapshot: !!data.content };
  }
  if (input.view === 'history-detail') {
    if (!validId(input.id)) throw new HttpsError('invalid-argument', 'Invalid newsletter history ID.');
    const doc = await collection.doc(input.id).get();
    if (!doc.exists) throw new HttpsError('not-found', 'This newsletter history record is no longer available.');
    const data = doc.data()!;
    let content = null;
    try { if (data.content) content = newsletterContent(data.content); } catch { /* Never render an invalid stored snapshot. */ }
    return { ...summary(doc.id, data), content };
  }
  let query = collection.orderBy('at', 'desc').orderBy(FieldPath.documentId(), 'desc');
  if (input.cursor != null) {
    const cursor = input.cursor as { at?: unknown; id?: unknown };
    if (!validId(cursor?.id) || typeof cursor.at !== 'string' || cursor.at.length > 40 || !Number.isFinite(Date.parse(cursor.at))) {
      throw new HttpsError('invalid-argument', 'Invalid history page. Refresh the history to continue.');
    }
    query = query.startAfter(cursor.at, cursor.id);
  }
  const page = await query.limit(21).get();
  const docs = page.docs.slice(0, 20);
  const last = docs.at(-1);
  return { items: docs.map(doc => summary(doc.id, doc.data())),
    nextCursor: page.size > 20 && last ? { at: last.data().at, id: last.id } : null };
}
