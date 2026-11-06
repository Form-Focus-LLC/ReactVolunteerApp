import { useEffect, useRef, useState } from 'react';
import { manageGuestEventRegistrations } from '../../services/guestEvents';
import { callableErrorMessage } from '../../libs/callables';
import { downloadCsv } from '../../services/mailingListExport';

type Registration = { id: string; firstName: string; lastName: string; eventDate: string; submittedAt: string; consentVersion: string; status: string };
export default function AdminGuestRegistrations({ eventId }: { eventId: string }) {
  const [items, setItems] = useState<Registration[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [revision, setRevision] = useState(0);
  const pending = useRef(false);
  useEffect(() => {
    let active = true;
    manageGuestEventRegistrations({ action: 'list', eventId }).then(result => {
      if (active) { setItems((result.data as { items: Registration[] }).items); setError(''); }
    }).catch(failure => { if (active) setError(callableErrorMessage(failure, 'Could not load guest registrations.')); });
    return () => { active = false; };
  }, [eventId, revision]);
  async function run(action: 'delete' | 'export') {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await manageGuestEventRegistrations({ action, eventId, ...(action === 'delete' ? { id: deleting, confirmed: reviewed } : {}) });
      if (action === 'export') { const data = result.data as { filename: string; csv: string }; downloadCsv(data.filename, data.csv); }
      else { setDeleting(''); setReviewed(false); setRevision(value => value + 1); }
    } catch (failure) { setError(callableErrorMessage(failure, 'Could not complete this registration action.')); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section aria-label="Guest registrations" className="mt-4 space-y-3 border-t pt-4">
    <h4 className="font-semibold">Guest registrations ({items.length})</h4>
    <p className="text-sm text-gray-600">These are local sign-ups. CSV export is for manual transfer; it does not send records to GivePulse. Review any exported or transferred copies when handling a deletion request.</p>
    <div className="flex gap-3"><button type="button" disabled={busy} onClick={() => setRevision(value => value + 1)} className="rounded border px-3 py-2">Refresh</button><button type="button" disabled={busy || !items.some(item => item.status === 'registered')} onClick={() => void run('export')} className="rounded border px-3 py-2">Export registrations CSV</button></div>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Guest names, submission dates, consent versions, and deletion requests</caption>
      <thead><tr>{['Name', 'Event date', 'Submitted', 'Consent', 'Status', 'Actions'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
      <tbody>{items.map(item => <tr key={item.id} className="border-t"><td className="p-2">{item.firstName} {item.lastName}</td><td className="p-2">{item.eventDate}</td><td className="p-2">{new Date(item.submittedAt).toLocaleString()}</td><td className="p-2">{item.consentVersion}</td><td className="p-2">{item.status === 'deletion-requested' ? 'Deletion requested' : 'Registered'}</td><td className="p-2"><button type="button" disabled={busy} onClick={() => { setDeleting(item.id); setReviewed(false); }} className="text-red-700 underline">Delete registration</button></td></tr>)}</tbody>
    </table></div>
    {deleting && <div className="space-y-3 rounded border border-red-200 p-3">
      <p>Delete {items.find(item => item.id === deleting)?.firstName} {items.find(item => item.id === deleting)?.lastName}’s registration? This removes their name, event details, and consent record from this site.</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} disabled={busy} className="mt-1" />I reviewed any exported or transferred copies and will handle those separately.</label>
      <button type="button" disabled={busy || !reviewed} onClick={() => void run('delete')} className="rounded bg-red-700 px-3 py-2 text-white disabled:opacity-50">Confirm deletion</button>{' '}
      <button type="button" disabled={busy} onClick={() => setDeleting('')} className="rounded border px-3 py-2">Keep registration</button>
    </div>}
  </section>;
}
