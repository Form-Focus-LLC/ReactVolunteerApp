import { logError } from '../../utils/logError';
import { useEffect, useRef, useState } from 'react';
import { callableErrorMessage, manageMailingContactsFn } from '../../libs/callables';
import { mailingEligibility, type MailingAudience, type MailingGroup } from '../../../../shared/src/mailingAudience';

export default function MailingAudiencePicker({ value, onChange, contacts, groups, disabled }: {
  value: MailingAudience; onChange: (value: MailingAudience) => void;
  contacts: any[]; groups: MailingGroup[]; disabled: boolean;
}) {
  const [search, setSearch] = useState('');
  const [report, setReport] = useState<{ eligible: number; excluded: number; duplicates: number } | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const generation = useRef(0);
  useEffect(() => { generation.current++; setReport(null); setError(''); setChecking(false); }, [value, contacts, groups]);
  useEffect(() => () => { generation.current++; }, []);
  const toggle = (field: 'contactIds' | 'groupIds', id: string) => onChange({ ...value,
    [field]: value[field].includes(id) ? value[field].filter(item => item !== id) : [...value[field], id] });
  const visible = contacts.filter(contact => [contact.name, contact.email].some(text => String(text || '').toLowerCase().includes(search.toLowerCase()))).slice(0, 100);
  async function review() {
    const version = ++generation.current; setChecking(true); setError(''); setReport(null);
    try {
      const data = (await manageMailingContactsFn({ action: 'previewAudience', audience: value })).data as any;
      if (version === generation.current) setReport(data);
    } catch (err) { void logError(err, 'MailingAudiencePicker-review', { operation: 'MailingAudiencePicker.review', source: 'app/src/components/admin/MailingAudiencePicker.tsx' }); if (version === generation.current) setError(callableErrorMessage(err, 'Could not review recipients.')); }
    finally { if (version === generation.current) setChecking(false); }
  }
  return <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-gray-300 p-4">
    <legend className="px-2 font-semibold">To — mailing contacts and groups</legend>
    <p className="text-sm">Choose draft recipients below. Test and scheduled-test emails still go only to your admin address. This does not send or subscribe anyone.</p>
    <label className="block">Message type
      <select className="ml-2 rounded border p-2" value={value.topic} onChange={e => onChange({ ...value, topic: e.target.value as MailingAudience['topic'] })}>
        <option value="newsletters">Newsletter</option><option value="reminders">Event reminder</option>
      </select>
    </label>
    <div className="flex flex-wrap gap-2" aria-label="Selected recipients">
      {value.groupIds.map(id => <button type="button" key={id} className="rounded border px-3 py-2" onClick={() => toggle('groupIds', id)} aria-label={`Remove group ${groups.find(group => group.id === id)?.name || 'unavailable'}`}>Group: {groups.find(group => group.id === id)?.name || 'Unavailable group'} ×</button>)}
      {value.contactIds.map(id => <button type="button" key={id} className="rounded border px-3 py-2" onClick={() => toggle('contactIds', id)} aria-label={`Remove recipient ${contacts.find(contact => contact.id === id)?.email || 'unavailable'}`}>{contacts.find(contact => contact.id === id)?.email || 'Removed contact'} ×</button>)}
      {!value.contactIds.length && !value.groupIds.length && <p>No recipients selected.</p>}
    </div>
    <details>
      <summary className="cursor-pointer py-2 font-medium">Add people or groups</summary>
      <div className="space-y-3 pt-3">
        <fieldset className="space-y-2"><legend className="font-medium">Groups</legend>
          {!groups.length && <p>Create groups in Mailing contacts below.</p>}
          {groups.map(group => <label key={group.id} className="flex gap-2"><input type="checkbox" checked={value.groupIds.includes(group.id)} onChange={() => toggle('groupIds', group.id)} />{group.name}</label>)}
        </fieldset>
        <label className="block">Find recipients<input className="ml-2 rounded border p-2" type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <p className="text-sm">Showing up to 100 matches; search to narrow. Select up to 200 individuals, or use groups. Missing permission, archives and unsubscribes are excluded.</p>
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {visible.map(contact => {
            const eligible = mailingEligibility(contact, value.topic), selected = value.contactIds.includes(contact.id);
            return <label key={contact.id} className="flex gap-2"><input type="checkbox" checked={selected} disabled={!selected && (!eligible || value.contactIds.length >= 200)}
              onChange={() => toggle('contactIds', contact.id)} />{contact.email}{contact.name ? ` — ${contact.name}` : ''}{!eligible ? ' (not eligible for this message type)' : ''}</label>;
          })}
          {!visible.length && <p>No contacts match.</p>}
        </div>
      </div>
    </details>
    <button type="button" className="rounded border border-emerald-800 px-3 py-2 disabled:opacity-50" disabled={checking || (!value.contactIds.length && !value.groupIds.length)} onClick={() => void review()}>{checking ? 'Checking…' : 'Review recipient count'}</button>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {report && <p role="status">{report.eligible} eligible unique addresses · {report.excluded} excluded · {report.duplicates} duplicate selections removed. Local permission review only; Brevo blocks are checked again before sending.</p>}
  </fieldset>;
}
