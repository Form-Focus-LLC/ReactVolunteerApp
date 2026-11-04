import { useEffect, useRef, useState } from 'react';
import { callableErrorMessage } from '../../libs/callables';
import { listPublicUpdates, publishAnnouncement, unpublishPublicUpdate, type PublicUpdate, type PublicUpdatesCursor } from '../../services/publicUpdates';
import { logError } from '../../utils/logError';

export default function AdminPublicUpdates() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [items, setItems] = useState<PublicUpdate[]>([]);
  const [cursor, setCursor] = useState<PublicUpdatesCursor | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const mounted = useRef(true);
  const listBusy = useRef(false);

  async function load(after: PublicUpdatesCursor | null) {
    if (listBusy.current) return;
    listBusy.current = true;
    setLoading(true);
    setError('');
    try {
      const page = await listPublicUpdates(after);
      if (!mounted.current) return;
      setItems(current => after ? [...current, ...page.items.filter(item => !current.some(old => old.id === item.id))] : page.items);
      setCursor(page.nextCursor);
    } catch (failure) {
      void logError(failure, 'admin-public-updates-list', { source: 'app/src/components/admin/AdminPublicUpdates.tsx' });
      if (mounted.current) setError('Could not load public updates.');
    } finally {
      listBusy.current = false;
      if (mounted.current) setLoading(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void load(null);
    return () => { mounted.current = false; };
  }, []);

  async function publish(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await publishAnnouncement(title, body, requestId);
      setTitle(''); setBody(''); setRequestId(crypto.randomUUID());
      setMessage('Announcement published on the website. No email was sent.');
      await load(null);
    } catch (failure) {
      void logError(failure, 'admin-public-updates-publish', { source: 'app/src/components/admin/AdminPublicUpdates.tsx' });
      setError(callableErrorMessage(failure, 'Could not publish the announcement.'));
    } finally { setBusy(false); }
  }

  async function remove(item: PublicUpdate) {
    if (busy || !window.confirm(`Remove “${item.title}” from the public website?`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await unpublishPublicUpdate(item.id);
      setItems(current => current.filter(post => post.id !== item.id));
      setMessage('Update removed from the public website.');
    } catch (failure) {
      void logError(failure, 'admin-public-updates-unpublish', { source: 'app/src/components/admin/AdminPublicUpdates.tsx' });
      setError(callableErrorMessage(failure, 'Could not remove the update.'));
    } finally { setBusy(false); }
  }

  return <section aria-labelledby="admin-public-updates-heading" className="rounded-2xl bg-white p-6 shadow-lg">
    <h2 id="admin-public-updates-heading" className="text-xl font-bold text-gray-800">Announcements &amp; newsletters</h2>
    <p className="mt-2 text-sm text-gray-600">Announcements appear on the homepage. To post a sent newsletter, open it in Mailing → Sent newsletter history and choose Post to website.</p>
    <form onSubmit={publish} className="mt-5 space-y-3">
      <label className="block text-sm font-semibold text-gray-800">Announcement title
        <input required maxLength={150} value={title} onChange={event => setTitle(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-300 p-3 font-normal" />
      </label>
      <label className="block text-sm font-semibold text-gray-800">Announcement text
        <textarea required maxLength={5000} rows={5} value={body} onChange={event => setBody(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-300 p-3 font-normal" />
      </label>
      <button type="submit" disabled={busy || loading || !title.trim() || !body.trim()} className="rounded-xl bg-teal-700 px-5 py-2.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">{busy ? 'Working…' : 'Publish announcement'}</button>
    </form>
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}
    {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    <div className="mt-8 border-t pt-5">
      <div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-gray-800">Currently on the website</h3><button type="button" onClick={() => void load(null)} disabled={loading} className="text-sm font-semibold text-teal-700 underline disabled:opacity-50">Refresh</button></div>
      {loading && <p role="status" className="mt-3 text-sm text-gray-600">Loading updates…</p>}
      {!loading && items.length === 0 && <p className="mt-3 text-sm text-gray-600">No public updates yet.</p>}
      <ul className="mt-3 space-y-2">{items.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"><div><p className="font-medium">{item.title}</p><p className="text-xs text-gray-600">{item.kind === 'newsletter' ? 'Newsletter' : 'Announcement'} · {new Date(item.publishedAt).toLocaleDateString()}</p></div><button type="button" disabled={busy} onClick={() => void remove(item)} className="rounded-lg border px-3 py-2 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50">Remove from website</button></li>)}</ul>
      {!loading && cursor && <button type="button" onClick={() => void load(cursor)} className="mt-3 rounded-lg border px-3 py-2 text-sm font-medium">Load older updates</button>}
    </div>
  </section>;
}
