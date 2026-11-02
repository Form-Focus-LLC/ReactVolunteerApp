import { logError } from '../../utils/logError';
// Shared mailing-list administration for web and desktop.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@runtime/app-context';
import { exportMailingListCsv } from '../../services/mailingListExport';
import { callableErrorMessage, manageMailingContactsFn } from '../../libs/callables';
import AdminEmailSettings from './AdminEmailSettings';
import ContactCsvImport from './ContactCsvImport';
import AdminNewsletter from './AdminNewsletter';
import AdminNewsletterHistory from './AdminNewsletterHistory';
import AdminNewsletterTemplates from './AdminNewsletterTemplates';
import type { NewsletterTemplateContent } from '../../libs/newsletterTemplates';
import MailingContactHistory from './MailingContactHistory';
import AccessibleDialog from '../shared/AccessibleDialog';
import MailingContactSettings from './MailingContactSettings';
import type { MailingGroup } from '../../../../shared/src/mailingAudience';

function formatDate(value: any): string {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Unknown';
}
const archived = (item: any) => !!item.archivedAt || item.status === 'archived';
const button = 'rounded-lg border border-emerald-800 px-3 py-2 text-emerald-900 disabled:opacity-50';

export default function AdminMailing() {
  const { mailingList = [], isAdmin, allUsers = [], openProfileForUser } = useApp();
  const [view, setView] = useState<'newsletter' | 'templates' | 'history' | 'contacts' | 'groups' | 'settings'>('newsletter');
  const [template, setTemplate] = useState<NewsletterTemplateContent | null>(null);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [membershipGroupId, setMembershipGroupId] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<{ action: 'archive' | 'link' | 'delete'; ids: string[] } | null>(null);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [history, setHistory] = useState<any>(null);
  const [settings, setSettings] = useState<string[] | null>(null);
  const [groups, setGroups] = useState<MailingGroup[]>([]);
  const [groupName, setGroupName] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    manageMailingContactsFn({ action: 'listGroups' }).then(result => {
      if (active) setGroups((result.data as any).groups || []);
    }).catch(err => { void logError(err, 'AdminMailing-action', { operation: 'AdminMailing.action', source: 'app/src/components/admin/AdminMailing.tsx' }); if (active) setError(callableErrorMessage(err, 'Could not load mailing groups. Reload to try again.')); });
    return () => { active = false; };
  }, [isAdmin]);
  const filtered = useMemo(() => mailingList.filter((item: any) => archived(item) === showArchived
    && (!groupFilter || item.groupIds?.includes(groupFilter))
    && [item.email, item.name, item.contactId || item.id, item.userId, item.importBatchId].some(value => String(value || '').toLowerCase().includes(search.trim().toLowerCase()))),
  [mailingList, showArchived, search, groupFilter]);
  const chosen = selected.filter(id => filtered.some((item: any) => item.id === id));
  const selectionPage = filtered.slice(0, 200).map((item: any) => item.id);
  if (!isAdmin) return null;

  const createGroup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setSuccess('');
    try {
      const result = await manageMailingContactsFn({ action: 'createGroup', name: groupName, confirmed: true });
      const updated = (result.data as any).groups as MailingGroup[];
      setMembershipGroupId(updated.find(group => group.name === groupName.trim().replace(/\s+/g, ' '))?.id || '');
      setGroups(updated); setGroupName(''); setGroupFilter(''); setSelected([]); setView('contacts'); setSuccess('Group saved. Select contacts below to add members.');
    } catch (err) { void logError(err, 'AdminMailing-createGroup', { operation: 'AdminMailing.createGroup', source: 'app/src/components/admin/AdminMailing.tsx' }); setError(callableErrorMessage(err, 'Could not save the group.')); }
    finally { lock.current = false; setBusy(false); }
  };

  const handleExport = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setSuccess('');
    try { const result = await exportMailingListCsv(); setSuccess(`Exported ${result.count} non-archived records to ${result.filename}.${result.truncated ? ' Export limit reached; this is not the complete list.' : ''}`); }
    catch (err) { void logError(err, 'AdminMailing-handleExport', { operation: 'AdminMailing.handleExport', source: 'app/src/components/admin/AdminMailing.tsx' }); setError(err?.message || 'Could not export the mailing list.'); }
    finally { lock.current = false; setBusy(false); }
  };
  const apply = async () => {
    if (!confirm || lock.current || (confirm.action === 'delete' && !deleteConfirmed)) return;
    lock.current = true; setBusy(true); setError(''); setSuccess('');
    try {
      const result = (await manageMailingContactsFn({ ...confirm, confirmed: true, ...(confirm.action === 'delete' ? { deleteHistory: true } : {}) })).data as any;
      setSuccess(confirm.action === 'archive' ? `Archived ${result.archived} contacts. History and suppression records were preserved.`
        : confirm.action === 'delete' ? `Permanently deleted ${result.deleted} mailing contacts and their local email history. Login accounts were not deleted; address-hash suppression remains. Brevo records were not changed.`
        : `Linked ${result.linked} verified profiles; ${result.unmatched} unmatched; ${result.conflicts} identity conflicts left unchanged.`);
      setSelected([]); setConfirm(null);
    } catch (err) { void logError(err, 'AdminMailing-apply', { operation: 'AdminMailing.apply', source: 'app/src/components/admin/AdminMailing.tsx' }); setError(callableErrorMessage(err, 'Could not confirm the change. Refresh before retrying.')); }
    finally { lock.current = false; setBusy(false); }
  };
  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-2xl font-bold text-stone-950">Mailing</h1><p className="mt-1 text-sm text-stone-600">Create newsletters, organize your audience, and review past sends.</p></div><p className="text-sm text-stone-600">{mailingList.filter((item: any) => !archived(item)).length} active contacts · {groups.length} groups</p></header>
    <nav aria-label="Mailing sections" className="flex gap-1 overflow-x-auto rounded-2xl border border-stone-200 bg-white p-2">
      {([['newsletter', 'Newsletter'], ['templates', 'Templates'], ['history', 'Sent history'], ['contacts', 'Contacts'], ['groups', 'Groups'], ['settings', 'Email settings']] as const).map(([id, label]) => <button type="button" key={id} data-log-action={`mailing.navigate.${id}`} aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)} className={`shrink-0 rounded-xl px-4 py-3 text-sm font-semibold ${view === id ? 'bg-emerald-900 text-white' : 'text-stone-600 hover:bg-stone-50'}`}>{label}</button>)}
    </nav>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">{error}</p>}
    <p role="status" aria-live="polite" className="text-sm text-emerald-800">{success}</p>
    <div className={view === 'newsletter' ? '' : 'hidden'}><AdminNewsletter groups={groups} template={template} onTemplateHandled={() => setTemplate(null)} onTemplateSaved={() => setLibraryVersion(value => value + 1)} onBrowseTemplates={() => setView('templates')} /></div>
    {view === 'templates' && <AdminNewsletterTemplates version={libraryVersion} onUse={value => { setTemplate(value); setView('newsletter'); }} />}
    {view === 'history' && <AdminNewsletterHistory />}
    {view === 'groups' && <section aria-labelledby="mailing-groups-heading" className="space-y-5">
      <div><h2 id="mailing-groups-heading" className="text-2xl font-bold">Mailing groups</h2><p className="mt-2 text-sm text-stone-600">Organize your audience for newsletters and event reminders. Group membership never changes a contact’s email permissions.</p></div>
      <div className="rounded-2xl border border-stone-200 bg-white p-5">      <form className="flex flex-wrap items-end gap-3" onSubmit={createGroup}>
        <label>Create a mailing group<input className="ml-2 rounded border p-2" value={groupName} maxLength={60} required disabled={busy} onChange={e => setGroupName(e.target.value)} placeholder="For example: Creek cleanup" /></label>
        <button className={button} disabled={busy || !groupName.trim()}>Create group</button>
      </form>
</div>
      {!groups.length && <div className="rounded-2xl border border-dashed bg-white p-10 text-center"><h3 className="font-semibold">Create your first group</h3><p className="mt-2 text-sm text-stone-600">Try Newsletter testers, Cleanup volunteers, or a neighborhood team.</p></div>}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{groups.map(group => { const members = mailingList.filter((item: any) => item.groupIds?.includes(group.id)); return <li key={group.id} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5"><h3 className="text-lg font-semibold">{group.name}</h3><p className="text-sm text-stone-600">{members.length} contacts · {members.filter((item: any) => !archived(item)).length} active</p><div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={() => { setGroupFilter(group.id); setSearch(''); setShowArchived(false); setSelected([]); setMembershipGroupId(group.id); setView('contacts'); }}>View members</button><button type="button" className={button} onClick={() => { setGroupFilter(''); setSearch(''); setShowArchived(false); setSelected([]); setMembershipGroupId(group.id); setView('contacts'); setSuccess(`Select contacts, then choose Groups / permissions to add them to ${group.name}.`); }}>Add contacts</button></div></li>; })}</ul>
    </section>}
    <div className={view === 'contacts' ? 'space-y-5' : 'hidden'}>
    <details className="rounded-2xl bg-white p-6 shadow-lg"><summary className="cursor-pointer font-semibold">Upload contacts from CSV</summary><div className="pt-4"><ContactCsvImport target="mailingList" /></div></details>
    <section className="space-y-4 rounded-2xl bg-white p-6 shadow-lg" aria-labelledby="mailing-heading">
      <h2 id="mailing-heading" className="text-xl font-bold">Mailing List ({filtered.length})</h2>
      <p className="text-sm">Archive removes contacts from the active list and exports, retaining their history and preventing accidental re-import. Linking uses verified email ownership, never names, and does not subscribe a user or create a login.</p>
      <p className="text-sm">Use groups to organize people. Newsletter and reminder permissions are separate; older contacts without recorded preferences need review.</p>
      <div className="flex flex-wrap items-center gap-3">
        <label>Search mailing contacts<input type="search" value={search} onChange={e => { setSearch(e.target.value); setSelected([]); }} className="ml-2 rounded border p-2" /></label>
        <label className="flex gap-2"><input type="checkbox" checked={showArchived} onChange={e => { setShowArchived(e.target.checked); setSelected([]); }} />Show archived contacts</label>
        <label>Filter group<select className="ml-2 rounded border p-2" value={groupFilter} onChange={e => { setGroupFilter(e.target.value); setMembershipGroupId(e.target.value); setSelected([]); }}><option value="">All groups</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
        <button type="button" className={button} onClick={handleExport} disabled={busy}>Export non-archived CSV</button>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={button} disabled={!chosen.length || busy} onClick={() => setConfirm({ action: 'link', ids: chosen })}>Link selected profiles ({chosen.length})</button>
        <button type="button" className={button} disabled={!chosen.length || busy} onClick={() => setSettings(chosen)}>Groups / permissions ({chosen.length})</button>
        {!showArchived && <button type="button" className={button} disabled={!chosen.length || busy} onClick={() => setConfirm({ action: 'archive', ids: chosen })}>Archive selected ({chosen.length})</button>}
        <button type="button" className={button} disabled={!chosen.length || busy} onClick={() => { setDeleteConfirmed(false); setConfirm({ action: 'delete', ids: chosen }); }}>Delete selected ({chosen.length})</button>
        {chosen.length > 0 && <button type="button" className={button} disabled={busy} onClick={() => setSelected([])}>Clear selection</button>}
      </div>
      <p className="text-sm">Select up to 200 entries at a time. Contact IDs match user UIDs after linking; the underlying mailing record ID stays stable. Original dates are never reset by linking or re-importing.</p>
      {!filtered.length ? <p>No {showArchived ? 'archived' : 'active'} contacts match this view.</p> : <div className="overflow-x-auto" role="region" aria-label="Mailing list subscribers" tabIndex={0}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Mailing contacts with upload dates, user links, and email history</caption>
          <thead><tr>
            <th className="p-2"><input type="checkbox" aria-label="Select first 200 visible contacts" checked={selectionPage.length > 0 && selectionPage.every(id => chosen.includes(id))}
              disabled={busy} onChange={e => setSelected(e.target.checked ? selectionPage : [])} /></th>
            <th className="p-2" scope="col">Contact / ID</th><th className="p-2" scope="col">Added</th><th className="p-2" scope="col">CSV uploaded</th>
            <th className="p-2" scope="col">Status / profile</th><th className="p-2" scope="col">Actions</th>
          </tr></thead>
          <tbody>{filtered.map((item: any) => <tr key={item.id} className="border-t">
            <td className="p-2"><input type="checkbox" aria-label={`Select ${item.email}`} checked={chosen.includes(item.id)} disabled={busy || (!chosen.includes(item.id) && chosen.length >= 200)}
              onChange={e => setSelected(e.target.checked ? [...chosen, item.id] : chosen.filter(id => id !== item.id))} /></td>
            <td className="p-2"><p>{item.email}</p><p>{item.name}</p><details><summary>Contact ID</summary><code className="break-all">{item.contactId || item.id}</code>
              {item.importBatchId && <p className="break-all">Import batch: {item.importBatchId}</p>}</details></td>
            <td className="p-2">{formatDate(item.addedAt || item.createdAt)}</td>
            <td className="p-2">{item.importedAt ? formatDate(item.importedAt) : item.source === 'admin-csv' ? 'Unknown' : 'Not recorded as CSV import'}</td>
            <td className="p-2"><p>{archived(item) ? 'archived' : item.status || (item.unsubscribedAt ? 'unsubscribed' : 'subscribed')}</p>
              <p>Groups: {groups.filter(group => item.groupIds?.includes(group.id)).map(group => group.name).join(', ') || 'None'}</p>
              <p>Newsletters: {item.preferences?.newsletters === true ? 'Yes' : item.preferences?.newsletters === false ? 'No' : 'Not recorded'} · Reminders: {item.preferences?.reminders === true ? 'Yes' : item.preferences?.reminders === false ? 'No' : 'Not recorded'}</p>
              {item.userId && allUsers.some((user: any) => user.id === item.userId)
                ? <button type="button" className="underline" onClick={() => openProfileForUser(item.userId)}>View linked profile</button>
                : <span>{item.userId ? 'Linked profile unavailable' : 'Mailing-only / not yet linked'}</span>}</td>
            <td className="p-2"><div className="flex flex-wrap gap-2">
              <button type="button" className={button} onClick={() => setHistory(item)}>Email history</button>
              <button type="button" className={button} disabled={busy} aria-label={`Groups / permissions for ${item.email}`} onClick={() => setSettings([item.id])}>Groups / permissions</button>
              {!archived(item) && <button type="button" className={button} disabled={busy} aria-label={`Archive ${item.email}`} onClick={() => setConfirm({ action: 'archive', ids: [item.id] })}>Archive</button>}
              <button type="button" className={button} disabled={busy} aria-label={`Delete ${item.email}`} onClick={() => { setDeleteConfirmed(false); setConfirm({ action: 'delete', ids: [item.id] }); }}>Delete</button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    </div>
    {view === 'settings' && <section className="space-y-4"><h2 className="text-2xl font-bold">Email settings</h2><AdminEmailSettings /></section>}
    {settings && <MailingContactSettings initialGroupId={membershipGroupId} contacts={mailingList.filter((item: any) => settings.includes(item.id))} groups={groups} onClose={() => setSettings(null)} onSaved={message => { setSettings(null); setSuccess(message); setSelected([]); }} />}
    {confirm && <AccessibleDialog label={confirm.action === 'archive' ? 'Confirm contact archive' : confirm.action === 'delete' ? 'Confirm permanent mailing deletion' : 'Confirm profile linking'} onClose={() => { if (!busy) setConfirm(null); }}>
      <div className="max-w-lg space-y-4 rounded-xl bg-white p-6">
        <h2 className="text-lg font-bold">{confirm.action === 'archive' ? 'Archive' : confirm.action === 'delete' ? 'Permanently delete' : 'Link'} {confirm.ids.length} selected contacts?</h2>
        <p>{confirm.action === 'archive' ? 'No user accounts or history will be deleted. These records will be excluded from the active mailing list and exports.' : confirm.action === 'delete'
          ? 'This cannot be undone here. Deletes the selected mailing records, cached history, and recorded tests/schedules for their addresses (including pending schedules). Site login accounts are kept. Brevo-held records are not deleted. A minimal address-hash suppression record prevents accidental re-import and future sends. In-progress or unconfirmed sends must be reconciled first. A batch may partly complete; refresh before retrying if an error occurs.'
          : 'Only exact verified email matches with existing profiles will be linked. Conflicts remain unchanged. Consent is not modified.'}</p>
        {confirm.action === 'delete' && <>
          <ul className="max-h-40 list-disc overflow-y-auto pl-5">{confirm.ids.map(id => <li key={id}>{mailingList.find((item: any) => item.id === id)?.email || 'Already removed contact'}</li>)}</ul>
          <label className="flex gap-2"><input type="checkbox" checked={deleteConfirmed} disabled={busy} onChange={e => setDeleteConfirmed(e.target.checked)} />Permanently delete these mailing contacts and their local email history.</label>
        </>}
        {error && <p role="alert" className="text-red-800">{error}</p>}
        <button type="button" className={button} disabled={busy || (confirm.action === 'delete' && !deleteConfirmed)} onClick={() => void apply()}>{busy ? 'Working…' : 'Confirm selected contacts'}</button>{' '}
        <button type="button" className={button} disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
      </div>
    </AccessibleDialog>}
    {history && <MailingContactHistory key={history.id} contact={history} onClose={() => setHistory(null)} />}
  </div>;
}
