import { useId, useRef, useState } from 'react';
import { CSV_MAX_BYTES, parseContactCsv, type ContactImportTarget } from '@watershed/shared';
import { callableErrorMessage, importContactsCsvFn } from '../../libs/callables';

type Preview = ReturnType<typeof parseContactCsv>;
type Summary = { added: number; existing: number; duplicates: number; excluded: number; dryRun: boolean };

export default function ContactCsvImport({ target }: { target: ContactImportTarget }) {
  const id = useId();
  const sequence = useRef(0);
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [consent, setConsent] = useState(false);
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const mailing = target === 'mailingList';
  const resetReview = () => { setSummary(null); setSuccess(''); };

  const selectFile = async (file?: File) => {
    const request = ++sequence.current;
    setCsv(''); setPreview(null); setError(''); resetReview();
    if (!file) return;
    try {
      if (!/\.csv$/i.test(file.name) || file.size > CSV_MAX_BYTES) throw new Error('Choose a UTF-8 .csv file, no larger than 1 MB.');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const parsed = parseContactCsv(text, target);
      if (request !== sequence.current) return;
      setCsv(text); setPreview(parsed);
    } catch (err) {
      if (request === sequence.current) setError((err as Error).message);
    }
  };
  const submit = async (dryRun: boolean) => {
    setBusy(true); setError(''); setSuccess('');
    try {
      const response = await importContactsCsvFn({ target, csv, dryRun, consentConfirmed: consent, consentSource: source });
      const result = response.data as Summary;
      if (dryRun) setSummary(result);
      else {
        setSuccess(`Imported ${result.added} contacts. Skipped ${result.existing} existing, ${result.duplicates} duplicate, and ${result.excluded} ineligible rows. No email was sent.`);
        setSummary(null); setPreview(null); setCsv('');
      }
    } catch (err) { setError(callableErrorMessage(err, 'Could not import CSV. Review the file and try again.')); }
    finally { setBusy(false); }
  };
  const ready = !!preview?.contacts.length && !preview.errors.length && (!mailing || (consent && source.trim().length > 0));

  return <section className="rounded-2xl bg-white p-6 shadow-sm space-y-4" aria-labelledby={`${id}-heading`} aria-busy={busy}>
    <h2 id={`${id}-heading`} className="text-xl font-bold">Import {mailing ? 'newsletter contacts' : 'volunteers'} from CSV</h2>
    <p id={`${id}-help`} className="text-sm text-gray-700">Up to 200 rows / 1 MB. Required columns: Email{!mailing && ', Name'}. Optional: Name, Phone, Status. Existing contacts are never overwritten. This does not create sign-in accounts or send email.</p>
    {mailing && <p className="text-sm text-gray-700">Only blank, subscribed, active, or confirmed Status rows are eligible. Unsubscribed, bounced, and other statuses are excluded; existing unsubscribes stay unchanged.</p>}
    <label htmlFor={`${id}-file`} className="block font-medium">Contact CSV file</label>
    <input id={`${id}-file`} type="file" accept=".csv,text/csv" disabled={busy} aria-describedby={`${id}-help`}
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
    {mailing && <fieldset disabled={busy} className="space-y-3">
      <legend className="font-medium">Newsletter permission</legend>
      <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={event => { setConsent(event.target.checked); resetReview(); }} />I confirm these contacts explicitly opted in to newsletters.</label>
      <label htmlFor={`${id}-source`} className="block">Where was permission collected?</label>
      <input id={`${id}-source`} value={source} maxLength={200} placeholder="For example: October cleanup newsletter opt-in sheet"
        onChange={event => { setSource(event.target.value); resetReview(); }} className="w-full rounded border p-2" />
    </fieldset>}
    {summary && <p role="status">Ready to add {summary.added} new contacts. {summary.existing} already exist and will be skipped. Confirm to save.</p>}
    <button type="button" disabled={!ready || busy} onClick={() => void submit(!summary)} className="rounded-lg bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">
      {busy ? 'Checking…' : summary ? `Confirm import of ${summary.added} contacts` : 'Check import'}
    </button>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {success && <p role="status" className="text-emerald-800">{success}</p>}
  </section>;
}
