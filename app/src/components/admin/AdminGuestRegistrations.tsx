import { useEffect, useRef, useState } from 'react';
import { manageGuestEventRegistrations } from '../../services/guestEvents';
import { callableErrorMessage } from '../../libs/callables';
import { downloadCsv } from '../../services/mailingListExport';

type Registration = { id: string; firstName: string; lastName: string; email?: string; participantCount?: number; minors?: Array<{ firstName: string; lastName: string; email: string }>; eventDate: string; submittedAt: string; consentVersion: string; status: string };
export default function AdminGuestRegistrations({ eventId }: { eventId: string }) {
  const [items, setItems] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [requestsOnly, setRequestsOnly] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [revision, setRevision] = useState(0);
  const pending = useRef(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    manageGuestEventRegistrations({ action: 'list', eventId }).then(result => {
      if (active) { setItems((result.data as { items: Registration[] }).items); setLoaded(true); setError(''); }
    }).catch(failure => { if (active) setError(callableErrorMessage(failure, 'Could not load guest registrations.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId, revision]);
  async function run(action: 'delete' | 'export') {
    if (pending.current || loading) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await manageGuestEventRegistrations({ action, eventId, ...(action === 'delete' ? { id: deleting, confirmed: reviewed } : {}) });
      if (action === 'export') { const data = result.data as { filename: string; csv: string }; downloadCsv(data.filename, data.csv); }
      else { setItems(previous => previous.filter(item => item.id !== deleting)); setDeleting(''); setReviewed(false); setRevision(value => value + 1); }
    } catch (failure) { setError(callableErrorMessage(failure, 'Could not complete this registration action.')); }
    finally { pending.current = false; setBusy(false); }
  }
  const requestedCount = items.filter(item => item.status === 'deletion-requested').length;
  const registeredCount = items.filter(item => item.status === 'registered').reduce((count, item) => count + (item.participantCount || 1), 0);
  const visibleItems = items.filter(item => !requestsOnly || item.status === 'deletion-requested')
    .sort((a, b) => Number(b.status === 'deletion-requested') - Number(a.status === 'deletion-requested')
      || a.submittedAt.localeCompare(b.submittedAt));
  const disabled = busy || loading;
  return <section aria-label="Guest registrations" className="mt-4 space-y-3 border-t pt-4">
    <h4 className="font-semibold">Guest registrations</h4>
    <p className="text-sm text-gray-600">These are local sign-ups. CSV export is for manual transfer; it does not send records to GivePulse. Review any exported or transferred copies when handling a deletion request.</p>
    {loaded && <p className="text-sm">{registeredCount} registered · {requestedCount} deletion {requestedCount === 1 ? 'request' : 'requests'}</p>}
    <div className="flex flex-wrap gap-3"><button type="button" disabled={disabled} onClick={() => setRevision(value => value + 1)} className="rounded border px-3 py-2 disabled:opacity-50">Refresh</button><button type="button" disabled={disabled || !registeredCount} onClick={() => void run('export')} className="rounded border px-3 py-2 disabled:opacity-50">Export registrations CSV</button></div>
    {loaded && items.length > 0 && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={requestsOnly} onChange={e => setRequestsOnly(e.target.checked)} className="mt-1" />Show deletion requests only</label>}
    {loading && <p role="status" className="text-sm text-gray-600">Loading guest registrations…</p>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {loaded && !loading && !error && visibleItems.length === 0 && <p role="status" className="rounded-lg bg-gray-50 p-3 text-sm">{requestsOnly ? 'No deletion requests to review.' : 'No guest registrations yet.'}</p>}
    {visibleItems.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Guest names, submission dates, consent versions, and deletion requests</caption>
      <thead><tr>{['Participants', 'Contact email', 'Event date', 'Submitted', 'Consent', 'Status', 'Actions'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
      <tbody>{visibleItems.map(item => <tr key={item.id} className="border-t"><td className="p-2"><p>{item.firstName} {item.lastName}</p>{!!item.minors?.length && <ul className="mt-2 space-y-2 text-xs text-gray-600" aria-label={`Minors registered by ${item.firstName} ${item.lastName}`}>{item.minors.map((minor, index) => <li key={index}>{minor.firstName} {minor.lastName} (minor)<br /><span className="break-all">{minor.email}</span></li>)}</ul>}</td><td className="p-2 break-all">{item.email || 'Not collected'}</td><td className="p-2">{item.eventDate}</td><td className="p-2">{new Date(item.submittedAt).toLocaleString()}</td><td className="p-2">{item.consentVersion}</td><td className="p-2">{item.status === 'deletion-requested' ? 'Deletion requested' : 'Registered'}</td><td className="p-2"><button type="button" disabled={disabled} aria-label={`Delete registration for ${item.firstName} ${item.lastName}`} onClick={() => { setDeleting(item.id); setReviewed(false); }} className="text-red-700 underline">Delete registration</button></td></tr>)}</tbody>
    </table></div>}
    {deleting && <div className="space-y-3 rounded border border-red-200 p-3">
      <p>Delete {items.find(item => item.id === deleting)?.firstName} {items.find(item => item.id === deleting)?.lastName}’s registration? This removes their name, email, event details, consent record, and all minors included in this registration from this site.</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} disabled={busy} className="mt-1" />I reviewed any exported or transferred copies and will handle those separately.</label>
      <button type="button" disabled={disabled || !reviewed} onClick={() => void run('delete')} className="rounded bg-red-700 px-3 py-2 text-white disabled:opacity-50">Confirm deletion</button>{' '}
      <button type="button" disabled={busy} onClick={() => setDeleting('')} className="rounded border px-3 py-2">Keep registration</button>
    </div>}
  </section>;
}
