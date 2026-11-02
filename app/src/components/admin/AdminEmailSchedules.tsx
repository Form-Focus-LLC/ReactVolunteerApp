import { logError } from '../../utils/logError';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@runtime/app-context';
import { callableErrorMessage } from '../../libs/callables';
import { changeEmailSchedule, loadEmailSchedules, type EmailSchedule } from '../../services/emailSchedules';
import FieldNotesEditor from './FieldNotesEditor';
import { fieldNotesText } from '../../../../shared/src/fieldNotes';
import NewsletterEditor from './NewsletterEditor';
import { textEmailDocument } from '../../../../shared/src/newsletterDocument';

const timeFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' });
function inputTime(iso: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
const button = 'rounded-lg border border-emerald-800 px-4 py-3 text-emerald-900 disabled:opacity-50';
const input = 'mt-1 block w-full rounded-lg border border-gray-400 p-3';

export default function AdminEmailSchedules({ draftRevision, disabled, recipient }: { draftRevision: number; disabled: boolean; recipient: string }) {
  const { currentUser } = useApp();
  const [rows, setRows] = useState<EmailSchedule[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [time, setTime] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [editing, setEditing] = useState<EmailSchedule | null>(null);
  const [cancelId, setCancelId] = useState('');
  // Retain a failed request ID until server state is successfully read back.
  const requestId = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    loadEmailSchedules().then(data => { if (active) { setRows(data); setLoaded(true); } })
      .catch(err => { void logError(err, 'AdminEmailSchedules-action', { operation: 'AdminEmailSchedules.action', source: 'app/src/components/admin/AdminEmailSchedules.tsx' }); if (active) setError(callableErrorMessage(err, 'Could not load scheduled emails.')); });
    return () => { active = false; };
  }, []);
  useEffect(() => { setConfirmed(false); }, [draftRevision, disabled]);
  async function run(data?: Record<string, unknown>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice(''); setConfirmed(false);
    try {
      if (data) await changeEmailSchedule(data);
      const next = await loadEmailSchedules();
      setRows(next); setLoaded(true); requestId.current = null;
      if (data) { setNotice('Schedule updated. No email was sent now.'); setEditing(null); setTime(''); setCancelId(''); }
    } catch (err) { void logError(err, 'AdminEmailSchedules-run', { operation: 'AdminEmailSchedules.run', source: 'app/src/components/admin/AdminEmailSchedules.tsx' });
      setError(callableErrorMessage(err, 'Could not confirm the update. Refresh the list before trying again.'));
      setLoaded(false); // Blocks another creation after an ambiguous response.
    } finally { lock.current = false; setBusy(false); }
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!confirmed || !loaded || busy || (!editing && disabled)) return;
    requestId.current ||= crypto.randomUUID();
    void run(editing
      ? { action: 'update', id: editing.id, revision: editing.revision, subject: editing.subject, body: editing.body, richDoc: editing.richDoc || null, ...(editing.fieldNotes ? { fieldNotes: editing.fieldNotes } : {}), ...(editing.previewText !== undefined ? { previewText: editing.previewText } : {}), centralTime: time, confirmed: true }
      : { action: 'create', id: requestId.current, draftRevision, centralTime: time, confirmed: true });
  }
  return <section aria-labelledby="email-schedules-heading" className="space-y-4 border-t border-gray-300 pt-6">
    <h3 id="email-schedules-heading" className="text-lg font-bold">Scheduled emails — dev tests</h3>
    <p className="text-sm">All times are Central (America/Chicago), including daylight saving time. Delivery starts within about five minutes of the selected time. No subscribers are contacted.</p>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <p role="status" aria-live="polite">{notice}</p>
    <form onSubmit={submit} className="space-y-3">
      {editing && <>
        <label className="block">Scheduled subject<input className={input} required maxLength={150} disabled={busy} value={editing.subject} onChange={e => { setEditing({ ...editing, subject: e.target.value }); setConfirmed(false); }} /></label>
        <label className="block">Scheduled preview text<input className={input} maxLength={160} disabled={busy} value={editing.previewText || ''} onChange={event => { setEditing({ ...editing, previewText: event.target.value }); setConfirmed(false); }} /></label>
        {editing.fieldNotes ? <FieldNotesEditor value={editing.fieldNotes} disabled={busy} onChange={fieldNotes => { const body = fieldNotesText(fieldNotes); setEditing({ ...editing, fieldNotes, body, richDoc: textEmailDocument(body) }); setConfirmed(false); }} /> : <NewsletterEditor label="Scheduled message" value={editing.richDoc || textEmailDocument(editing.body || '')} disabled={busy}
          onChange={(richDoc, body) => { setEditing({ ...editing, body, richDoc }); setConfirmed(false); }} />}
      </>}
      <label className="block">Send date and time (Central)<input type="datetime-local" className={input} required disabled={busy} value={time} onChange={e => { setTime(e.target.value); setConfirmed(false); }} /></label>
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={confirmed} disabled={busy || !loaded || (!editing && disabled)} onChange={e => setConfirmed(e.target.checked)} className="mt-1" />
        Schedule one real test email to {recipient}. I have reviewed the {editing ? 'edited message' : 'saved newsletter preview'}.</label>
      <div className="flex flex-wrap gap-3">
        <button className={button} disabled={busy || !loaded || !confirmed || !time || (!editing && disabled)}>{editing ? 'Save schedule changes' : 'Schedule saved newsletter test'}</button>
        {editing && <button type="button" className={button} disabled={busy} onClick={() => { setEditing(null); setTime(''); setConfirmed(false); }}>Discard schedule edits</button>}
      </div>
      {!editing && disabled && <p className="text-sm">Save the newsletter draft and configure Brevo before scheduling.</p>}
    </form>
    <button type="button" className={button} disabled={busy} onClick={() => void run()}>Refresh scheduled emails</button>
    <p className="text-sm">Most recent 100 schedules. Event reminders follow the event date: 9 AM Central the day before an opted-in RSVP. Event reminders can be cancelled here; change the event date to move them. Emails already dispatching cannot be recalled.</p>
    {loaded && !rows.length && <p>No scheduled emails yet.</p>}
    <ul className="space-y-3">{rows.map(row => <li key={row.id} className="space-y-2 rounded-lg border border-gray-300 p-4 break-words">
      <p className="font-semibold">{row.subject || `Event reminder (${row.eventId})`}</p>
      <p>{timeFormat.format(new Date(row.scheduledFor))} Central · {row.status}</p>
      <p className="text-sm">To: {row.to}</p><p className="text-sm">{row.message}</p>
      {row.status === 'scheduled' && <div className="flex flex-wrap gap-3">
        {row.kind === 'newsletter-test' && row.ownerUid === currentUser?.id && <button type="button" className={button} disabled={busy} onClick={() => { setEditing({ ...row }); setTime(inputTime(row.scheduledFor)); setConfirmed(false); }}>Edit scheduled email</button>}
        <button type="button" className={button} disabled={busy} onClick={() => setCancelId(row.id)}>Cancel scheduled email</button>
        {cancelId === row.id && <div className="w-full space-y-2"><p>Cancel this pending email{row.kind === 'event-reminder' ? ' and turn off the RSVP reminder' : ''}?</p>
          <button type="button" className={button} disabled={busy} onClick={() => void run({ action: 'cancel', id: row.id })}>Yes, cancel this email</button>{' '}
          <button type="button" className={button} disabled={busy} onClick={() => setCancelId('')}>Keep scheduled</button>
        </div>}
      </div>}
    </li>)}</ul>
  </section>;
}
