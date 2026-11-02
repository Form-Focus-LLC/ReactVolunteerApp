import { logError } from '../../utils/logError';
import { useEffect, useId, useRef, useState } from 'react';
import { CSV_MAX_BYTES, parseContactCsv, type ContactImportTarget } from '@watershed/shared';
import { callableErrorMessage, importContactsCsvFn } from '../../libs/callables';

type Preview = ReturnType<typeof parseContactCsv>;
type Summary = { added: number; existing: number; duplicates: number; excluded: number; dryRun: boolean };

export default function ContactCsvImport({ target }: { target: ContactImportTarget }) {
  const id = useId();
  const sequence = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef('');
  const committing = useRef(false);
  // Remains true after an uncertain save response until its outcome is resolved.
  const commitAttempted = useRef(false);
  const locked = useRef(false);
  const [cancelling, setCancelling] = useState(false);
  const [reading, setReading] = useState(false);
  useEffect(() => () => { sequence.current++; }, []);
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [consent, setConsent] = useState(false);
  const [permissionType, setPermissionType] = useState('newsletters');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const mailing = target === 'mailingList';
  const resetReview = () => { setSummary(null); setSuccess(''); };

  const selectFile = async (file?: File) => {
    const request = ++sequence.current;
    requestId.current = crypto.randomUUID();
    commitAttempted.current = false;
    setReading(!!file);
    setCsv(''); setPreview(null); setError(''); resetReview();
    if (!file) return;
    try {
      if (!/\.csv$/i.test(file.name) || file.size > CSV_MAX_BYTES) throw new Error('Choose a UTF-8 .csv file, no larger than 1 MB.');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const parsed = parseContactCsv(text, target);
      if (request !== sequence.current) return;
      setCsv(text); setPreview(parsed);
    } catch (err) { void logError(err, 'ContactCsvImport-selectFile', { operation: 'ContactCsvImport.selectFile', source: 'app/src/components/admin/ContactCsvImport.tsx' });
      if (request === sequence.current) setError((err as Error).message);
    } finally { if (request === sequence.current) setReading(false); }
  };
  const submit = async (dryRun: boolean) => {
    if (locked.current) return;
    locked.current = true; committing.current = !dryRun;
    if (!dryRun) commitAttempted.current = true;
    const operation = ++sequence.current;
    setBusy(true); setError(''); setSuccess('');
    try {
      const response = await importContactsCsvFn({ target, csv, dryRun, consentConfirmed: consent, consentSource: source, requestId: requestId.current,
        ...(mailing ? { preferences: { newsletters: permissionType !== 'reminders', reminders: permissionType !== 'newsletters' } } : {}) });
      if (operation !== sequence.current) return;
      const result = response.data as Summary;
      if (dryRun) setSummary(result);
      else {
        setSuccess(`Imported ${result.added} contacts. Skipped ${result.existing} existing, ${result.duplicates} duplicate, and ${result.excluded} ineligible rows. No email was sent.`);
        setSummary(null); setPreview(null); setCsv('');
        setConsent(false); setSource(''); setPermissionType('newsletters');
        requestId.current = '';
        commitAttempted.current = false;
        if (inputRef.current) inputRef.current.value = '';
      }
    } catch (err) { void logError(err, 'ContactCsvImport-submit', { operation: 'ContactCsvImport.submit', source: 'app/src/components/admin/ContactCsvImport.tsx' }); if (operation === sequence.current) setError(callableErrorMessage(err, 'Could not confirm the import. Retry with the same file or cancel to check its outcome.')); }
    finally { if (operation === sequence.current) { locked.current = false; committing.current = false; setBusy(false); } }
  };
  const cancel = async () => {
    if (cancelling) return;
    const operation = ++sequence.current;
    setCancelling(true); setError('');
    try {
      let completed = false;
      // A cancellation marker also resolves an earlier lost commit response.
      // File parsing and dry-run validation cannot save contacts. Cancelling
      // those stages must work offline and against older deployed backends.
      if (commitAttempted.current && requestId.current) {
        const response = await importContactsCsvFn({ action: 'cancel', target, requestId: requestId.current });
        completed = (response.data as { completed?: boolean }).completed === true;
      }
      if (operation !== sequence.current) return;
      setCsv(''); setPreview(null); setSummary(null); setConsent(false); setSource('');
      setPermissionType('newsletters');
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
      requestId.current = '';
      commitAttempted.current = false;
      setSuccess(completed ? `The import had already completed before cancellation. Its contacts remain saved; ${mailing ? 'use the mailing list selection controls to archive them.' : 'review the saved entries in the volunteers list.'}` : 'Import cancelled. No contacts were saved by this request.');
    } catch (err) { void logError(err, 'ContactCsvImport-cancel', { operation: 'ContactCsvImport.cancel', source: 'app/src/components/admin/ContactCsvImport.tsx' });
      setError(callableErrorMessage(err, 'Cancellation could not be confirmed. Keep this file selected and retry Cancel import to check the outcome.'));
    } finally { if (operation === sequence.current) { locked.current = false; committing.current = false; setBusy(false); setReading(false); setCancelling(false); } }
  };
  const ready = !!preview?.contacts.length && !preview.errors.length && (!mailing || (consent && source.trim().length > 0));

  return <section className="rounded-2xl bg-white p-6 shadow-sm space-y-4" aria-labelledby={`${id}-heading`} aria-busy={busy}>
    <h2 id={`${id}-heading`} className="text-xl font-bold">Import {mailing ? 'mailing contacts' : 'volunteers'} from CSV</h2>
    <p id={`${id}-help`} className="text-sm text-gray-700">Up to 200 rows / 1 MB. Required columns: Email{!mailing && ', Name'}. Optional: Name, Phone, Status. Existing contacts are never overwritten. This does not create sign-in accounts or send email.</p>
    {mailing && <p className="text-sm text-gray-700">Only blank, subscribed, active, or confirmed Status rows are eligible. Unsubscribed, bounced, and other statuses are excluded; existing unsubscribes stay unchanged.</p>}
    <label htmlFor={`${id}-file`} className="block font-medium">Contact CSV file</label>
    <input ref={inputRef} id={`${id}-file`} type="file" accept=".csv,text/csv" disabled={busy || cancelling} aria-describedby={`${id}-help`}
      onChange={event => void selectFile(event.target.files?.[0])} className="block w-full rounded border p-2" />
    {preview && <>
      <p role="status">{preview.contacts.length} eligible contacts; {preview.duplicates} duplicate rows; {preview.excluded} excluded rows.</p>
      {!!preview.errors.length && <div role="alert"><p>Fix these errors before importing:</p><ul className="list-disc pl-6">{preview.errors.map(message => <li key={message}>{message}</li>)}</ul></div>}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Contact preview">
        <table className="w-full text-left text-sm"><caption>Preview (first 10 contacts)</caption>
          <thead><tr><th scope="col">Email</th><th scope="col">Name</th><th scope="col">Phone</th></tr></thead>
          <tbody>{preview.contacts.slice(0, 10).map(contact => <tr key={contact.email}><td className="p-2">{contact.email}</td><td>{contact.name}</td><td>{contact.phone}</td></tr>)}</tbody>
        </table>
      </div>
    </>}
    {mailing && <fieldset disabled={busy || cancelling} className="space-y-3">
      <legend className="font-medium">Email permission</legend>
      <label className="block">Import permission type<select className="ml-2 rounded border p-2" value={permissionType} onChange={event => { setPermissionType(event.target.value); setConsent(false); resetReview(); }}>
        <option value="newsletters">Newsletters only</option><option value="reminders">Event reminders only</option><option value="both">Newsletters and event reminders</option>
      </select></label>
      <p className="text-sm">Applies to all new contacts in this file. Split files when people requested different types. Existing contacts and permissions are never overwritten.</p>
      <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={event => { setConsent(event.target.checked); resetReview(); }} />I confirm these contacts explicitly opted in to {permissionType === 'newsletters' ? 'newsletters' : permissionType === 'reminders' ? 'event reminders' : 'newsletters and event reminders'}.</label>
      <label htmlFor={`${id}-source`} className="block">Where was permission collected?</label>
      <input id={`${id}-source`} value={source} maxLength={200} placeholder="For example: October cleanup newsletter opt-in sheet"
        onChange={event => { setSource(event.target.value); resetReview(); }} className="w-full rounded border p-2" />
    </fieldset>}
    {summary && <p role="status">Ready to add {summary.added} new contacts. {summary.existing} already exist and will be skipped. Confirm to save.</p>}
    <button type="button" disabled={!ready || busy || cancelling} onClick={() => void submit(!summary)} className="rounded-lg bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">
      {busy ? committing.current ? 'Importing…' : 'Checking…' : summary ? `Confirm import of ${summary.added} contacts` : 'Check import'}
    </button>
    {(preview || csv || busy || reading || requestId.current) && <button type="button" disabled={cancelling} onClick={() => void cancel()} className="ml-3 rounded-lg border border-gray-500 px-4 py-2">{cancelling ? 'Cancelling…' : 'Cancel import'}</button>}
    {busy && committing.current && <p role="status">Saving the import atomically. Cancel will stop it if it has not committed yet; it cannot undo an already completed import.</p>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {success && <p role="status" className="text-emerald-800">{success}</p>}
  </section>;
}
