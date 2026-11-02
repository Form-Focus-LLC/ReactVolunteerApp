import { logError } from '../../utils/logError';
import { useEffect, useRef, useState } from 'react';
import { FileUp, LayoutTemplate } from 'lucide-react';
import { listNewsletterTemplates, loadNewsletterTemplate, saveNewsletterTemplate, deleteNewsletterTemplate, readTemplateFile, type NewsletterTemplateItem } from '../../services/newsletterTemplates';
import { fieldNotesStarter } from '../../../../shared/src/fieldNotesStarter';
import { validateFieldNotes } from '../../../../shared/src/fieldNotes';
import { textEmailDocument } from '../../../../shared/src/newsletterDocument';
import { parseNewsletterTemplate, type NewsletterTemplateContent } from '../../libs/newsletterTemplates';
import AccessibleDialog from '../shared/AccessibleDialog';

const button = 'rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 disabled:opacity-50';
export default function AdminNewsletterTemplates({ onUse, version }: { onUse: (template: NewsletterTemplateContent) => void; version: number }) {
  const [items, setItems] = useState<NewsletterTemplateItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [remove, setRemove] = useState<NewsletterTemplateItem | null>(null);
  const lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    setBusy(true); setError('');
    listNewsletterTemplates().then(page => { if (active) { setItems(page.items); setNext(page.nextPageToken); } })
      .catch((failure) => { void logError(failure, 'AdminNewsletterTemplates-action', { operation: 'AdminNewsletterTemplates.action', source: 'app/src/components/admin/AdminNewsletterTemplates.tsx' }); if (active) setError('Could not load templates. Try refreshing the library.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [version]);
  async function perform(action: () => Promise<void>) {
    if (lock.current || busy) return;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try { await action(); }
    catch (err) { void logError(err, 'AdminNewsletterTemplates-perform', { operation: 'AdminNewsletterTemplates.perform', source: 'app/src/components/admin/AdminNewsletterTemplates.tsx' }); setError(err instanceof Error ? err.message : 'Could not complete the template action.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function refresh() { const page = await listNewsletterTemplates(); setItems(page.items); setNext(page.nextPageToken); }
  return <section aria-labelledby="templates-heading" className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="templates-heading" className="text-2xl font-bold">Templates</h2><p className="mt-1 text-sm text-stone-600">Reusable newsletter content, shared privately with administrators.</p></div><button type="button" className={button} disabled={busy} onClick={() => void perform(refresh)}>Refresh templates</button></div>
    <article className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-emerald-200 bg-[#f4f0e8] p-6"><div className="max-w-xl"><p className="text-xs font-bold uppercase tracking-widest text-emerald-900">Built-in starter</p><h3 className="mt-2 text-xl font-bold">Tillery Field Notes</h3><p className="mt-2 text-sm text-stone-600">Your supplied design: green masthead, event invitations, impact figures, stories and photos. Customize, reorder or hide sections, then save your own reusable copy.</p></div><button type="button" className={button} onClick={() => onUse({ version: 1, name: 'Tillery Field Notes', subject: fieldNotesStarter.subject, previewText: fieldNotesStarter.preheader, richDoc: textEmailDocument('Field Notes newsletter'), fieldNotes: validateFieldNotes(fieldNotesStarter) })}>Use Field Notes starter</button></article>
    <form className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6" onSubmit={event => { event.preventDefault(); if (!file) return; void perform(async () => {
      const parsed = parseNewsletterTemplate(await readTemplateFile(file), file.name, name);
      await saveNewsletterTemplate(parsed.template); await refresh(); setFile(null); setName(''); if (input.current) input.current.value = '';
      setMessage(['Template imported. Choose Use template to review it in your draft.', ...parsed.warnings].join(' '));
    }); }}>
      <h3 className="flex items-center gap-2 text-lg font-semibold"><FileUp size={20} aria-hidden="true" />Import a template</h3>
      <p className="text-sm text-stone-600">Import an HTML or newsletter JSON file, up to 1 MB. Supported formatting is retained; complex layouts are simplified. Images must be published on tillerystreetvolunteers.org and have descriptions.</p>
      <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-semibold">Template file<input ref={input} type="file" accept=".html,.htm,.json" className="mt-2 block w-full text-sm" disabled={busy} onChange={event => { const value = event.target.files?.[0] || null; setFile(value); setName(value?.name.replace(/\.(html?|json)$/i, '').slice(0, 100) || ''); }} /></label>
        <label className="block text-sm font-semibold">Imported template name<input className="mt-2 w-full rounded-xl border p-3" maxLength={100} required value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label></div>
      <button className={button} disabled={busy || !file || !name.trim()}>Import template</button>
    </form>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">{error}</p>}
    <p role="status" className="text-sm text-emerald-800">{busy ? 'Working with templates…' : message}</p>
    {!busy && !items.length && !error && <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center"><LayoutTemplate className="mx-auto mb-3 text-emerald-800" size={32} aria-hidden="true" /><h3 className="font-semibold">Your template library starts here</h3><p className="mt-2 text-sm text-stone-600">Import a template above, or use Save as template while writing a newsletter.</p></div>}
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map(item => <li key={item.path} className="flex flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-5"><div className="flex items-center gap-3"><LayoutTemplate size={22} className="text-emerald-800" aria-hidden="true" /><h3 className="break-words font-semibold">{item.name}</h3></div><p className="break-words text-sm text-stone-600">{item.subject || 'Subject set when you write the newsletter'}</p><p className="text-xs text-stone-500">Imported or saved {new Date(item.createdAt).toLocaleString()}</p><div className="mt-auto flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} aria-label={`Use template ${item.name}`} onClick={() => void perform(async () => onUse(await loadNewsletterTemplate(item.path)))}>Use template</button><button type="button" className={button} disabled={busy} aria-label={`Delete template ${item.name}`} onClick={() => setRemove(item)}>Delete</button></div></li>)}</ul>
    {next && <button type="button" className={button} disabled={busy} onClick={() => void perform(async () => { const page = await listNewsletterTemplates(next); setItems(current => [...current, ...page.items.filter(item => !current.some(old => old.path === item.path))]); setNext(page.nextPageToken); })}>Load more templates</button>}
    {remove && <AccessibleDialog label="Delete newsletter template" onClose={() => { if (!busy) setRemove(null); }}><div className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6"><h3 className="text-xl font-bold">Delete “{remove.name}”?</h3><p>This removes the saved template file. Existing drafts and newsletter history keep their own copies.</p><button type="button" className={button} disabled={busy} onClick={() => void perform(async () => { await deleteNewsletterTemplate(remove.path); setRemove(null); await refresh(); setMessage('Template deleted.'); })}>Delete template file</button><button type="button" className={button} disabled={busy} onClick={() => setRemove(null)}>Cancel</button></div></AccessibleDialog>}
  </section>;
}
