import { logError } from '../../utils/logError';
import { useEffect, useState } from 'react';
import { callableErrorMessage, getMailingContactHistoryFn } from '../../libs/callables';
import AccessibleDialog from '../shared/AccessibleDialog';

export default function MailingContactHistory({ contact, onClose }: { contact: any; onClose: () => void }) {
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    getMailingContactHistoryFn({ id: contact.id }).then(response => { if (active) setResult(response.data); })
      .catch(err => { void logError(err, 'MailingContactHistory-action', { operation: 'MailingContactHistory.action', source: 'app/src/components/admin/MailingContactHistory.tsx' }); if (active) setError(callableErrorMessage(err, 'Could not load email history.')); });
    return () => { active = false; };
  }, [contact.id]);
  const refresh = async (item: any) => {
    setBusy(true); setError('');
    try { setResult((await getMailingContactHistoryFn({ id: contact.id, refresh: { id: item.id, source: item.source } })).data); }
    catch (err) { void logError(err, 'MailingContactHistory-refresh', { operation: 'MailingContactHistory.refresh', source: 'app/src/components/admin/MailingContactHistory.tsx' }); setError(callableErrorMessage(err, 'Could not refresh Brevo reports. Previously recorded history is unchanged.')); }
    finally { setBusy(false); }
  };
  return <AccessibleDialog label="Contact email history" onClose={onClose}>
    <section className="max-w-3xl w-full space-y-4 bg-white p-6 rounded-xl max-h-[85vh] overflow-y-auto">
      <div className="flex justify-between gap-4"><h2 className="text-xl font-bold">Email history: {contact.email}</h2><button type="button" onClick={onClose} className="border rounded p-2">Close</button></div>
      <p className="text-sm break-all">Contact ID: {contact.contactId || contact.id}</p>
      <p className="text-sm">Accepted means Brevo accepted the request—not that the person received or read it. Delivered events are reported by Brevo. Archived contacts retain this history.</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {!result && !error && <p role="status">Loading history…</p>}
      {result && <>
        <p className="text-sm">{result.note}</p>
        {result.truncated && <p role="alert">This view is limited to 100 records per message type. It is not a complete history.</p>}
        {!result.messages.length && <p>No recorded emails for this address in this backend.</p>}
        <ul className="space-y-3">{result.messages.map((item: any) => <li key={`${item.source}/${item.id}`} className="border rounded p-3 space-y-2">
          <h3 className="font-semibold">{item.subject}</h3><p>{item.at ? new Date(item.at).toLocaleString() : 'Date unknown'} · {item.status}</p>
          <p className="text-sm">{item.message}</p>
          {item.campaignId && <p className="text-xs">Campaign: {item.campaignId}</p>}
          {item.providerMessageId && <p className="text-xs break-all">Message: {item.providerMessageId}</p>}
          <ul>{item.events.map((event: any) => <li key={`${event.at}:${event.status}`}>{event.status} · {new Date(event.at).toLocaleString()}</li>)}</ul>
          {!item.events.length && <p className="text-sm">No provider delivery events recorded. This does not prove non-delivery.</p>}
          {item.limited && <p className="text-sm">Provider event history is truncated.</p>}
          {item.checkedAt && <p className="text-xs">Last checked: {new Date(item.checkedAt).toLocaleString()}</p>}
          {(item.campaignId || item.providerMessageId) && <button type="button" disabled={busy} onClick={() => void refresh(item)} className="rounded border border-emerald-800 px-3 py-2 disabled:opacity-50">Refresh delivery report</button>}
        </li>)}</ul>
      </>}
      <p role="status" aria-live="polite">{busy ? 'Checking Brevo…' : ''}</p>
    </section>
  </AccessibleDialog>;
}
