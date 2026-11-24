import { logError } from '../../utils/logError';
import { useEffect, useRef, useState } from 'react';
import { loadNewsletterHistory, loadNewsletterHistoryDetail, type NewsletterHistoryKind, type NewsletterHistoryItem, type NewsletterHistoryDetail, type NewsletterHistoryCursor } from '../../services/newsletters';
import { emailDocumentHtml } from '../../../../shared/src/newsletterDocument';
import { fieldNotesEmail } from '../../../../shared/src/fieldNotesEmail';
import AccessibleDialog from '../shared/AccessibleDialog';
import { publishNewsletterToSite } from '../../services/publicUpdates';
import { callableErrorMessage } from '../../libs/callables';

const button = 'rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50';
const resultLabel = (status: string) => ({ accepted: 'Accepted by Brevo', simulated: 'Simulated · no email sent', pending: 'Pending', unknown: 'Unconfirmed · review in Brevo', failed: 'Failed' }[status] || 'Unknown result');
function HistoryList({ kind }: { kind: NewsletterHistoryKind }) {
  const [items, setItems] = useState<NewsletterHistoryItem[]>([]), [cursor, setCursor] = useState<NewsletterHistoryCursor | null>(null);
  const [busy, setBusy] = useState(true), [error, setError] = useState('');
  const [detail, setDetail] = useState<NewsletterHistoryDetail | null>(null);
  const [posting, setPosting] = useState(false), [postError, setPostError] = useState(''), [postedId, setPostedId] = useState('');
  const live = useRef(true), lock = useRef(false);
  useEffect(() => {
    live.current = true;
    loadNewsletterHistory(kind).then(page => { if (live.current) { setItems(page.items); setCursor(page.nextCursor); } })
      .catch((failure) => { void logError(failure, 'AdminNewsletterHistory-action', { operation: 'AdminNewsletterHistory.action', source: 'app/src/components/admin/AdminNewsletterHistory.tsx' }); if (live.current) setError('Could not load newsletter history. Try refreshing.'); })
      .finally(() => { if (live.current) setBusy(false); });
    return () => { live.current = false; };
  }, [kind]);
  async function perform(action: () => Promise<void>) {
    if (busy || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (failure) { void logError(failure, 'AdminNewsletterHistory-perform', { operation: 'AdminNewsletterHistory.perform', source: 'app/src/components/admin/AdminNewsletterHistory.tsx' }); if (live.current) setError('Could not load this newsletter history. Try refreshing.'); }
    finally { lock.current = false; if (live.current) setBusy(false); }
  }
  async function postNewsletter() {
    if (!detail || posting || detail.status !== 'accepted' || !detail.content) return;
    setPosting(true); setPostError('');
    try {
      await publishNewsletterToSite(detail.id);
      if (live.current) setPostedId(detail.id);
    } catch (failure) {
      void logError(failure, 'AdminNewsletterHistory-post', { operation: 'AdminNewsletterHistory.post', source: 'app/src/components/admin/AdminNewsletterHistory.tsx' });
      if (live.current) setPostError(callableErrorMessage(failure, 'Could not post this newsletter to the website.'));
    } finally { if (live.current) setPosting(false); }
  }
  let html = '';
  try { if (detail?.content?.fieldNotes) html = fieldNotesEmail(detail.content.fieldNotes, detail.content.subject, detail.content.previewText || ''); else if (detail?.content?.richDoc) html = emailDocumentHtml(detail.content.richDoc); } catch { /* Plain text remains available below. */ }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-stone-600">{items.length} recorded {kind === 'tests' ? 'test' : 'newsletter'} attempts loaded</p><button type="button" className={button} disabled={busy} onClick={() => void perform(async () => { const page = await loadNewsletterHistory(kind); if (live.current) { setItems(page.items); setCursor(page.nextCursor); } })}>Refresh history</button></div>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">{error}</p>}
    {busy && <p role="status">Loading newsletter history…</p>}
    {!busy && !items.length && !error && <div className="rounded-2xl border border-dashed bg-white p-10 text-center"><h3 className="font-semibold">No {kind === 'tests' ? 'test emails' : 'newsletters'} recorded yet</h3><p className="mt-2 text-sm text-stone-600">Attempts appear here after a send is requested. Saving a draft does not send an email.</p></div>}
    {!!items.length && <div role="region" aria-label="Newsletter send history" tabIndex={0} className="overflow-x-auto rounded-2xl border border-stone-200 bg-white"><table className="w-full text-left text-sm"><caption className="sr-only">Recorded newsletter send attempts</caption><thead className="bg-stone-50 text-stone-600"><tr>{['Newsletter', 'Date', kind === 'tests' ? 'Test recipient' : 'Recipients', 'Result', 'Details'].map(label => <th key={label} scope="col" className="p-4 font-semibold">{label}</th>)}</tr></thead><tbody>{items.map(item => <tr key={item.id} className="border-t"><td className="min-w-48 p-4"><p className="font-semibold">{item.subject}</p><p className="mt-1 text-xs text-stone-500">Draft revision {item.revision}{item.campaignId ? ` · Campaign ${item.campaignId}` : ''}</p></td><td className="p-4">{item.at ? new Date(item.at).toLocaleString() : 'Date unknown'}</td><td className="p-4">{kind === 'tests' ? item.to : `Up to ${item.count}`}</td><td className="p-4"><span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${item.status === 'failed' || item.status === 'unknown' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>{resultLabel(item.status)}</span></td><td className="p-4"><button type="button" className={button} disabled={busy} aria-label={`View newsletter ${item.subject}`} onClick={() => void perform(async () => { const data = await loadNewsletterHistoryDetail(kind, item.id); if (live.current) setDetail(data); })}>View newsletter</button></td></tr>)}</tbody></table></div>}
    {cursor && <button type="button" className={button} disabled={busy} onClick={() => void perform(async () => { const page = await loadNewsletterHistory(kind, cursor); if (live.current) { setItems(current => [...current, ...page.items.filter(item => !current.some(old => old.id === item.id))]); setCursor(page.nextCursor); } })}>Load older newsletters</button>}
    {detail && <AccessibleDialog label="Newsletter history details" onClose={() => setDetail(null)}><article className="max-h-[85vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6"><div className="flex items-start justify-between gap-4"><h3 className="text-xl font-bold">{detail.subject}</h3><button type="button" className={button} onClick={() => setDetail(null)}>Close</button></div><p className="text-sm text-stone-600">{resultLabel(detail.status)} · revision {detail.revision}</p><p className="text-sm">{detail.message}</p>{detail.content ? <div className="rounded-xl border p-5"><p className="mb-4 text-sm text-stone-500">{detail.content.previewText}</p>{detail.content.fieldNotes && html ? <iframe title="Sent Field Notes preview" sandbox="" referrerPolicy="no-referrer" className="h-[720px] w-full border-0" srcDoc={html} /> : html ? <div className="break-words" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="whitespace-pre-wrap break-words">{detail.content.body}</p>}</div> : <p className="rounded-xl bg-stone-50 p-4 text-sm">This older attempt did not retain a copy of the message. Its recorded outcome is shown above.</p>}{kind === 'newsletters' && detail.status === 'accepted' && detail.content && <div className="border-t pt-4"><p className="mb-3 text-sm text-stone-600">Posting makes the newsletter title, preview, and text public on the homepage. It does not send email.</p><button type="button" className={button} disabled={posting || postedId === detail.id} onClick={() => void postNewsletter()}>{posting ? 'Posting…' : postedId === detail.id ? 'Posted to website' : 'Post to website'}</button>{postError && <p role="alert" className="mt-2 text-sm text-red-800">{postError}</p>}</div>}</article></AccessibleDialog>}
  </>;
}
export default function AdminNewsletterHistory() {
  const [kind, setKind] = useState<NewsletterHistoryKind>('newsletters');
  return <section aria-labelledby="sent-history-heading" className="space-y-5"><div><h2 id="sent-history-heading" className="text-2xl font-bold">Sent newsletter history</h2><p className="mt-2 max-w-3xl text-sm text-stone-600">Newsletter and test attempts, including failures and unconfirmed results. Accepted means the provider accepted the request; it does not confirm inbox delivery. Individual delivery reports remain in each contact’s Email history.</p></div><label className="block text-sm font-semibold">History type<select className="ml-3 rounded-xl border bg-white p-3" value={kind} onChange={event => setKind(event.target.value as NewsletterHistoryKind)}><option value="newsletters">Newsletters</option><option value="tests">Test emails</option></select></label><HistoryList key={kind} kind={kind} /></section>;
}
