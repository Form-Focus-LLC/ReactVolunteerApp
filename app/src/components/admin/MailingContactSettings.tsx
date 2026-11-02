import { logError } from '../../utils/logError';
import { useRef, useState } from 'react';
import AccessibleDialog from '../shared/AccessibleDialog';
import { callableErrorMessage, manageMailingContactsFn } from '../../libs/callables';
import type { MailingGroup } from '../../../../shared/src/mailingAudience';

export default function MailingContactSettings({ contacts, groups, onClose, onSaved, initialGroupId }: {
  contacts: any[]; groups: MailingGroup[]; initialGroupId?: string; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [mode, setMode] = useState<'membership' | 'preferences'>('membership');
  const [groupId, setGroupId] = useState(initialGroupId || groups[0]?.id || '');
  const [operation, setOperation] = useState('add');
  const [preferences, setPreferences] = useState({ newsletters: contacts.length === 1 && contacts[0].preferences?.newsletters === true,
    reminders: contacts.length === 1 && contacts[0].preferences?.reminders === true });
  const [source, setSource] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const needsSource = mode === 'preferences' && (preferences.newsletters || preferences.reminders);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || !confirmed) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const { data } = await manageMailingContactsFn({ action: mode, ids: contacts.map(contact => contact.id), confirmed: true,
        ...(mode === 'membership' ? { groupId, operation } : { preferences, consentSource: source, consentConfirmed: true }) });
      onSaved(`Updated ${(data as any).updated} contacts. ${mode === 'membership' ? 'Group membership does not change email permission.' : 'Unsubscribe and archive status were not changed.'}`);
    } catch (err) { void logError(err, 'MailingContactSettings-save', { operation: 'MailingContactSettings.save', source: 'app/src/components/admin/MailingContactSettings.tsx' }); setError(callableErrorMessage(err, 'Could not update contacts. Refresh before retrying.')); }
    finally { lock.current = false; setBusy(false); }
  }
  const button = 'rounded border border-emerald-800 px-3 py-2 disabled:opacity-50';
  return <AccessibleDialog label="Edit mailing groups and permissions" onClose={() => { if (!busy) onClose(); }}>
    <form className="max-w-lg space-y-4 rounded-xl bg-white p-6" onSubmit={save}>
      <h2 className="text-lg font-bold">Edit {contacts.length} mailing contacts</h2>
      <fieldset disabled={busy} className="space-y-3">
        <label className="block">Change<select className="ml-2 rounded border p-2" value={mode} onChange={e => { setMode(e.target.value as typeof mode); setConfirmed(false); }}>
          <option value="membership">Group membership</option><option value="preferences">Email permissions</option>
        </select></label>
        {mode === 'membership' ? <>
          <p>Groups organize contacts. They never override newsletter/reminder permissions, archives or unsubscribes.</p>
          <label className="block">Group<select className="ml-2 rounded border p-2" value={groupId} onChange={e => { setGroupId(e.target.value); setConfirmed(false); }} required>
            {!groups.length && <option value="">Create a group first</option>}
            {groups.map(group => <option value={group.id} key={group.id}>{group.name}</option>)}
          </select></label>
          <label className="block">Membership action<select className="ml-2 rounded border p-2" value={operation} onChange={e => { setOperation(e.target.value); setConfirmed(false); }}>
            <option value="add">Add to group</option><option value="remove">Remove from group</option>
          </select></label>
        </> : <>
          <p>This replaces the two permissions for every selected contact. Only enable a type the person actually requested. Leaving both unchecked disables both types; it does not change their global unsubscribe status.</p>
          <label className="flex gap-2"><input type="checkbox" checked={preferences.newsletters} onChange={e => { setPreferences({ ...preferences, newsletters: e.target.checked }); setConfirmed(false); }} />Newsletters</label>
          <label className="flex gap-2"><input type="checkbox" checked={preferences.reminders} onChange={e => { setPreferences({ ...preferences, reminders: e.target.checked }); setConfirmed(false); }} />Event reminders</label>
          <label className="block">Permission source<input className="mt-1 w-full rounded border p-2" value={source} maxLength={200} required={needsSource} placeholder="For example: signed reminder opt-in at cleanup"
            onChange={e => { setSource(e.target.value); setConfirmed(false); }} /></label>
        </>}
        <label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{mode === 'preferences' ? 'I reviewed all selected contacts and have permission for every enabled email type.' : 'Apply this group change to all selected contacts.'}</label>
      </fieldset>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      <button type="submit" className={button} disabled={busy || !contacts.length || !confirmed || (mode === 'membership' && !groupId) || (needsSource && !source.trim())}>{busy ? 'Saving…' : 'Save contact settings'}</button>{' '}
      <button type="button" className={button} disabled={busy} onClick={onClose}>Cancel</button>
    </form>
  </AccessibleDialog>;
}
