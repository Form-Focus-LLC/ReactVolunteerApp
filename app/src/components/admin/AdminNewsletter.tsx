import { useEffect, useRef, useState } from 'react';
import { useApp } from '@runtime/app-context';
import { callableErrorMessage } from '../../libs/callables';
import { loadNewsletterDraft, saveNewsletterDraft, sendNewsletterTest, type NewsletterDraft } from '../../services/newsletters';
import AdminEmailSchedules from './AdminEmailSchedules';

export default function AdminNewsletter() {
  const { isAdmin } = useApp();
  const [saved, setSaved] = useState<NewsletterDraft | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    loadNewsletterDraft().then(data => {
      if (!active) return;
      setSaved(data); setSubject(data.subject); setBody(data.body);
    }).catch(err => { if (active) setError(callableErrorMessage(err, 'Could not load newsletter draft.')); });
    return () => { active = false; };
  }, [isAdmin]);
  if (!isAdmin) return null;
  const dirty = subject !== saved?.subject || body !== saved?.body;
  const unresolved = saved?.lastTest && ['pending', 'unknown'].includes(saved.lastTest.status);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!saved || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage(''); setConfirmed(false);
    try {
      const result = await saveNewsletterDraft({ subject, body, revision: saved.revision });
      setSaved({ ...saved, ...result }); setSubject(result.subject); setBody(result.body);
      setMessage('Draft saved. No email was sent.');
    } catch (err) { setError(callableErrorMessage(err, 'Could not save the newsletter draft.')); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function test() {
    if (!saved || dirty || !confirmed || unresolved || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage(''); setConfirmed(false);
    try {
      const lastTest = await sendNewsletterTest(saved.revision);
      setSaved(current => current ? { ...current, lastTest } : current);
      setMessage(lastTest.message || 'Test request recorded.');
    } catch (err) {
      setError(callableErrorMessage(err, 'Could not confirm the test result. Reload before trying again.'));
      // A dropped client response may hide a successful send. Do not offer
      // another send until persisted server state has been read back.
      try { setSaved(await loadNewsletterDraft()); }
      catch { setSaved(current => current ? { ...current, configured: false } : current); }
    } finally { busyRef.current = false; setBusy(false); }
  }
  return (
    <section aria-labelledby="newsletter-heading" className="space-y-4 rounded-2xl bg-white p-6 shadow-lg">
      <h2 id="newsletter-heading" className="text-xl font-bold text-gray-800">Newsletter editor</h2>
      <p className="text-sm text-gray-700">Test-only setup. Save a shared draft, preview it, and email a test to yourself. Subscriber sending is disabled.</p>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
      <p role="status" aria-live="polite" className="text-sm text-emerald-800">{message}</p>
      {!saved ? <p>{error ? 'Reload this page to try again.' : 'Loading newsletter…'}</p> : <>
        <p className="text-sm text-gray-700">From: {saved.sender.name} &lt;{saved.sender.email}&gt;</p>
        {!saved.configured && <p className="text-amber-900">The Brevo API connection is not configured for this backend. Drafts can still be saved.</p>}
        <form onSubmit={save} className="space-y-4">
          <label className="block font-medium text-gray-800">Newsletter subject
            <input value={subject} maxLength={150} required disabled={busy}
              onChange={e => { setSubject(e.target.value); setConfirmed(false); }}
              className="mt-1 w-full rounded-lg border border-gray-400 p-3" />
          </label>
          <label className="block font-medium text-gray-800">Newsletter message
            <textarea value={body} maxLength={20000} required rows={9} disabled={busy}
              onChange={e => { setBody(e.target.value); setConfirmed(false); }}
              aria-describedby="newsletter-format" className="mt-1 w-full rounded-lg border border-gray-400 p-3" />
          </label>
          <p id="newsletter-format" className="text-sm text-gray-600">Plain text only; line breaks are preserved. HTML and template code are displayed as text.</p>
          <button type="submit" disabled={busy || !dirty || !subject.trim() || !body.trim()}
            className="rounded-lg bg-emerald-800 px-4 py-3 font-medium text-white disabled:opacity-50">{busy ? 'Working…' : 'Save newsletter draft'}</button>
          {dirty && <p className="text-sm text-amber-900">Unsaved changes. Save before sending a test.</p>}
        </form>
        <section aria-label="Newsletter preview" className="space-y-3 rounded-xl border border-gray-300 bg-stone-50 p-5 break-words">
          <p className="text-sm font-medium">TEST PREVIEW — not sent to subscribers</p>
          <h3 className="text-lg font-bold">{subject || 'Your subject'}</h3>
          <p className="whitespace-pre-wrap">{body || 'Your message will appear here.'}</p>
          <hr /><p>{saved.sender.name}</p><p className="text-sm">This preview was requested by the administrator receiving it.</p>
        </section>
        <label className="flex items-start gap-3 text-sm text-gray-800">
          <input type="checkbox" checked={confirmed} disabled={busy || dirty || !!unresolved || !saved.configured || !saved.revision}
            onChange={e => setConfirmed(e.target.checked)} className="mt-1 h-4 w-4" />
          Send one real test email to my verified admin address: {saved.testRecipient}. No subscribers will receive it.
        </label>
        <button type="button" onClick={test} disabled={busy || dirty || !confirmed || !!unresolved || !saved.configured}
          className="rounded-lg border border-emerald-800 px-4 py-3 font-medium text-emerald-900 disabled:opacity-50">Send test to my email</button>
        {saved.lastTest && <div className="space-y-1 text-sm text-gray-700" aria-label="Last newsletter test">
          <p>Last test: {saved.lastTest.status} · draft revision {saved.lastTest.revision} · {saved.lastTest.to}</p>
          {saved.lastTest.campaignId && <p>Brevo campaign ID: {saved.lastTest.campaignId}</p>}
          <p>{saved.lastTest.message}</p>
          {unresolved && <p role="alert">Test result is unconfirmed. Check Brevo before retrying; automatic resending is blocked.</p>}
        </div>}
        {saved.schedulingEnabled && <AdminEmailSchedules draftRevision={saved.revision} disabled={busy || dirty || !saved.configured || !saved.revision} recipient={saved.testRecipient} />}
      </>}
    </section>
  );
}
