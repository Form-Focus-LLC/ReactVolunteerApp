import { useEffect, useRef, useState } from 'react';
import { listPublicUpdates, type PublicUpdate, type PublicUpdatesCursor } from '../../services/publicUpdates';
import { logError } from '../../utils/logError';

export default function PublicUpdatesFeed() {
  const [items, setItems] = useState<PublicUpdate[]>([]);
  const [cursor, setCursor] = useState<PublicUpdatesCursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);

  async function load(after: PublicUpdatesCursor | null) {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError('');
    try {
      const page = await listPublicUpdates(after);
      if (!mounted.current) return;
      setItems(current => after
        ? [...current, ...page.items.filter(item => !current.some(old => old.id === item.id))]
        : page.items);
      setCursor(page.nextCursor);
    } catch (failure) {
      void logError(failure, 'public-updates-list', { source: 'app/src/components/user/PublicUpdatesFeed.tsx' });
      if (mounted.current) setError('Updates could not be loaded. Please try again.');
    } finally {
      busy.current = false;
      if (mounted.current) setLoading(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void load(null);
    return () => { mounted.current = false; };
  }, []);

  return <section aria-labelledby="home-updates-heading" className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
    <h2 id="home-updates-heading" className="text-xl font-bold text-gray-800">Announcements &amp; newsletters</h2>
    <p className="mt-1 text-sm text-gray-600">Updates from Friends of Tillery Fields, newest first.</p>
    <div role="region" aria-label="Announcements and newsletters" tabIndex={0} className="mt-4 max-h-[30rem] space-y-3 overflow-y-auto overscroll-contain pr-1">
      {!loading && !error && items.length === 0 && <p className="rounded-xl bg-emerald-50 px-4 py-5 text-sm text-emerald-900">No announcements yet. Check back soon.</p>}
      {items.map(item => {
        const open = expanded === item.id;
        return <article key={item.id} className="rounded-xl border border-gray-200 bg-stone-50 p-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-900">
            <span className="rounded-full bg-emerald-100 px-2 py-1">{item.kind === 'newsletter' ? 'Newsletter' : 'Announcement'}</span>
            <time dateTime={item.publishedAt} className="font-normal text-gray-600">{new Date(item.publishedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</time>
          </div>
          <h3 className="mt-2 text-lg font-semibold text-gray-900">{item.title}</h3>
          {item.previewText && <p className="mt-1 text-sm text-gray-600">{item.previewText}</p>}
          <p id={`update-body-${item.id}`} className={`mt-3 whitespace-pre-wrap break-words text-sm text-gray-800 ${open ? '' : 'line-clamp-3'}`}>{item.body}</p>
          {item.body.length > 180 && <button type="button" aria-expanded={open} aria-controls={`update-body-${item.id}`}
            onClick={() => setExpanded(open ? null : item.id)} className="mt-2 text-sm font-semibold text-teal-700 underline hover:text-teal-900">
            {open ? 'Show less' : `Read full ${item.kind}`}
          </button>}
        </article>;
      })}
      {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-900">{error} <button type="button" onClick={() => void load(cursor)} className="underline">Retry</button></div>}
      {loading && <p role="status" className="p-3 text-sm text-gray-600">Loading updates…</p>}
      {!loading && cursor && <button type="button" onClick={() => void load(cursor)} className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-teal-800 hover:bg-gray-50">Load older updates</button>}
    </div>
  </section>;
}
