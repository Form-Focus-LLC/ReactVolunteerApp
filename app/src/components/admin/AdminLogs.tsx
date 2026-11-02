import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, Download, RefreshCw, Search, ScrollText } from 'lucide-react';
import { logError } from '../../utils/logError';
import { normalizeAdminLogs, sanitizeLogActorName, sanitizeUserName, type AdminLogEntry } from '@watershed/shared';
import { useApp } from '@runtime/app-context';
import { exportAllAdminLogs, fetchAllAdminLogs } from '../../services/adminLogs';

function actorLabel(log: AdminLogEntry): string {
  if (log.surface === 'server' && !log.actorUid) return 'Background service';
  return log.actorName || sanitizeLogActorName(log.actorEmail.split('@')[0]) || (log.actorUid ? `Account ${log.actorUid.slice(0, 8)}` : log.type === 'error' ? 'Anonymous visitor' : 'Unknown administrator');
}

function dateLabel(log: AdminLogEntry): string {
  return log.timestampMs ? new Date(log.timestampMs).toLocaleString() : 'Unknown time';
}

function formatData(value: unknown) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value, null, 2) || ''; } catch { return '[Unable to display recorded data]'; }
}
type DisplayLog = AdminLogEntry & { actorNameFromProfile?: boolean };
function LogDetails({ log }: { log: DisplayLog }) {
  const diagnostics = log.diagnostics;
  const rows = [
    ['Record', log.id], ['Source', log.source], ['Status', log.status], ['Context', log.context],
    ['Performed by', actorLabel(log)], ['Account ID', log.actorUid], ['Verified account email', log.actorEmail],
    ['Name source', log.actorNameFromProfile ? 'Current account profile; this older record did not retain a name' : log.actorName ? 'Recorded with this event' : ''],
    ['Administrator account', log.actorIsAdmin ? 'Yes, at the time of this event' : ''],
    ['Operation attempted', diagnostics?.operation], ['Code location', diagnostics?.source],
    ['Error type / code', [diagnostics?.error?.name, diagnostics?.error?.code].filter(Boolean).join(' · ')],
    ['Session / operation correlation', diagnostics?.correlationId],
    ['Service / build', [diagnostics?.service, diagnostics?.revision].filter(Boolean).join(' · ')],
    ['Page', log.url], ['Browser / device', log.userAgent],
    ['Connection / visibility', [typeof diagnostics?.online === 'boolean' ? diagnostics.online ? 'online' : 'offline' : '', diagnostics?.visibility].filter(Boolean).join(' · ')],
    ['Occurrences', String(log.count || 1)], ['Last seen', log.lastSeenIso],
  ].filter(([, value]) => !!value);
  return <div className="space-y-5 border-t border-gray-200 bg-slate-50 p-5">
    <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">{rows.map(([label, value]) => <div key={label} className="min-w-0"><dt className="font-semibold text-slate-700">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-slate-900">{value}</dd></div>)}</dl>
    {!!diagnostics?.breadcrumbs?.length && <section><h3 className="mb-2 font-semibold">Breadcrumbs · oldest first</h3><ol className="space-y-2 text-sm">{diagnostics.breadcrumbs.map((item, index) => <li key={index} className="rounded border bg-white p-3"><time>{item.at}</time><p className="break-words font-mono">{item.category} · {item.action} · {item.status}{item.durationMs ? ` · ${item.durationMs} ms` : ''}</p>{item.route && <p className="break-words">{item.route}</p>}</li>)}</ol></section>}
    {(log.stack || diagnostics?.error?.stack) && <section><h3 className="mb-2 font-semibold">Stack trace</h3><pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-900 p-4 text-xs text-slate-100">{log.stack || diagnostics?.error?.stack}</pre></section>}
    {!!diagnostics?.causes?.length && <section><h3 className="mb-2 font-semibold">Original causes</h3>{diagnostics.causes.map((cause, index) => <pre key={index} className="mb-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded border bg-white p-4 text-xs">{[cause.name, cause.code, cause.message, cause.stack].filter(Boolean).join('\n')}</pre>)}</section>}
    {log.details && <section><h3 className="mb-2 font-semibold">Additional recorded data</h3><pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border bg-white p-4 text-xs">{formatData(log.details)}</pre></section>}
    {!diagnostics && log.type === 'error' && <p className="text-sm text-slate-600">This older record has no operation breadcrumbs. Only data captured when it occurred is available.</p>}
  </div>;
}

export default function AdminLogs() {
  const { adminAuditLogs = [], errorLogs = [], allUsers = [] } = useApp();
  const recent = useMemo(() => normalizeAdminLogs(adminAuditLogs, errorLogs), [adminAuditLogs, errorLogs]);
  const [allLogs, setAllLogs] = useState<AdminLogEntry[] | null>(null);
  const [selectedTag, setSelectedTag] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<'load' | 'export' | ''>('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  // Loading history must not freeze out new live errors/actions.
  const logs = useMemo<DisplayLog[]>(() => {
    const merged = new Map((allLogs || []).map(log => [log.id, log]));
    recent.forEach(log => merged.set(log.id, log));
    const profiles = new Map<string, { userName?: unknown; name?: unknown }>(allUsers.map(user => [String(user.id), user]));
    return [...merged.values()].map(log => {
      if (log.actorName || !log.actorUid) return log;
      const profile = profiles.get(log.actorUid);
      const username = sanitizeUserName(profile?.userName);
      const name = username ? `@${username}` : sanitizeLogActorName(profile?.name);
      return name ? { ...log, actorName: name, actorNameFromProfile: true } : log;
    }).sort((a, b) => b.timestampMs - a.timestampMs || a.id.localeCompare(b.id));
  }, [allLogs, recent, allUsers]);

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    logs.forEach(log => log.tags.forEach(item => counts.set(item, (counts.get(item) || 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [logs]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return logs.filter(log => {
      if (selectedTag && !log.tags.includes(selectedTag)) return false;
      if (!needle) return true;
      return [
        log.action, log.summary, log.context, log.actorName, log.actorEmail, log.actorUid,
        log.resourceType, log.resourceId, log.tags.join(' '), log.stack, log.url,
        formatData(log.details), formatData(log.diagnostics),
      ].some(value => value.toLowerCase().includes(needle));
    });
  }, [logs, search, selectedTag]);

  const loadAll = async () => {
    setBusy('load'); setError(''); setNotice('');
    try {
      const loaded = await fetchAllAdminLogs();
      setAllLogs(loaded);
      setNotice(`Loaded all ${loaded.length.toLocaleString()} log entries.`);
    } catch (cause) {
      void logError(cause, 'AdminLogs-load', { source: 'app/src/components/admin/AdminLogs.tsx', operation: 'Load all diagnostic logs' });
      setError(cause instanceof Error ? cause.message : 'Could not load all logs.');
    } finally { setBusy(''); }
  };

  const exportAll = async () => {
    setBusy('export'); setError(''); setNotice('');
    try {
      const result = await exportAllAdminLogs();
      setNotice(`Downloaded ${result.count.toLocaleString()} entries as ${result.filename}.`);
    } catch (cause) {
      void logError(cause, 'AdminLogs-export', { source: 'app/src/components/admin/AdminLogs.tsx', operation: 'Export diagnostic logs' });
      setError(cause instanceof Error ? cause.message : 'Could not export the logs.');
    } finally { setBusy(''); }
  };

  const shown = filtered.slice(0, 500);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><ScrollText size={24} />Activity logs</h2>
          <p className="mt-1 text-sm text-gray-600">Administrator actions identify the verified account that performed them. Client errors are kept alongside them for investigation.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={loadAll} disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw size={16} className={busy === 'load' ? 'animate-spin' : ''} />
            {allLogs ? 'Refresh all' : 'Load all'}
          </button>
          <button type="button" onClick={exportAll} disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">
            <Download size={16} />{busy === 'export' ? 'Preparing CSV…' : 'Export all CSV'}
          </button>
        </div>
      </div>

      {(notice || error) && (
        <div role={error ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-teal-200 bg-teal-50 text-teal-800'}`}>
          {error || notice}
        </div>
      )}

      <div className="rounded-xl bg-white p-4 shadow-sm">
        <label className="relative block">
          <Search size={17} className="pointer-events-none absolute left-3 top-2.5 text-gray-400" />
          <input aria-label="Search activity logs" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search action, person, resource, message, or tag"
            className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100" />
        </label>
        <div className="mt-3 flex max-h-28 flex-wrap gap-2 overflow-auto" aria-label="Filter logs by tag">
          <button type="button" onClick={() => setSelectedTag('')}
            className={`rounded-full px-3 py-1 text-xs font-medium ${selectedTag === '' ? 'bg-slate-800 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
            All ({logs.length})
          </button>
          {tags.map(([item, count]) => (
            <button type="button" key={item} onClick={() => setSelectedTag(item)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${selectedTag === item ? 'bg-slate-800 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
              {item} ({count})
            </button>
          ))}
        </div>
        {(selectedTag || search) && <button type="button" onClick={() => { setSelectedTag(''); setSearch(''); }} className="mt-3 text-sm text-teal-700 underline">Clear filters</button>}
      </div>

      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        <div className="flex flex-wrap justify-between gap-2 border-b border-gray-200 px-5 py-3 text-sm text-gray-600">
          <span>{filtered.length.toLocaleString()} matching {allLogs ? 'all stored logs' : 'recent live logs'}</span>
          {filtered.length > shown.length && <span>Showing newest {shown.length.toLocaleString()}; use CSV for the complete result.</span>}
        </div>
        {shown.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-gray-500">No logs match this filter.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {shown.map(log => (
              <details key={log.id} className="group">
                <summary className="cursor-pointer list-none px-5 py-4 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-teal-700 [&::-webkit-details-marker]:hidden">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {log.type === 'error' && <AlertTriangle size={16} className="text-red-600" aria-label="Error" />}
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${log.type === 'error' ? 'bg-red-100 text-red-700' : 'bg-teal-100 text-teal-800'}`}>
                        {log.action || log.context || log.type}
                      </span>
                      <span className="text-sm font-medium text-gray-900">{log.summary || 'No summary recorded'}</span>
                    </div>
                    <p className="mt-1 break-words text-xs text-gray-600">
                      {log.actorIsAdmin && <span className="font-semibold">Admin: </span>}
                      {actorLabel(log)}
                      {log.actorNameFromProfile ? ' (current profile)' : ''}
                      {log.actorUid ? ` · ID ${log.actorUid.slice(0, 8)}` : ''}
                      {log.resourceType ? ` · ${log.resourceType}${log.resourceId ? ` ${log.resourceId}` : ''}` : ''}
                      {log.surface ? ` · ${log.surface}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {log.tags.map(item => <span key={item} className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">{item}</span>)}
                    </div>
                  </div>
                  <time className="shrink-0 text-xs text-gray-500" dateTime={log.timestampIso || undefined}>{dateLabel(log)}</time>
                  <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" />
                </div>
                </summary>
                <LogDetails log={log} />
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
