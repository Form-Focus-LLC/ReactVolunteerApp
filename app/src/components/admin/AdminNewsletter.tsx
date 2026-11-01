import { useEffect, useRef, useState } from 'react';
import { useApp } from '@runtime/app-context';
import { callableErrorMessage } from '../../libs/callables';
import { loadNewsletterDraft, saveNewsletterDraft, sendNewsletterTest, sendNewsletter, type NewsletterDraft } from '../../services/newsletters';
import AdminEmailSchedules from './AdminEmailSchedules';
import MailingAudiencePicker from './MailingAudiencePicker';
import NewsletterEditor from './NewsletterEditor';
import { textEmailDocument, emailDocumentHtml, validateEmailDocument, type EmailNode } from '../../../../shared/src/newsletterDocument';
import { emptyMailingAudience, type MailingAudience, type MailingGroup } from '../../../../shared/src/mailingAudience';

export default function AdminNewsletter({ groups = [] }: { groups?: MailingGroup[] }) {
  const { isAdmin, mailingList = [] } = useApp();
  const [saved, setSaved] = useState<NewsletterDraft | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [richDoc, setRichDoc] = useState<EmailNode>(() => textEmailDocument(''));
  const [audience, setAudience] = useState<MailingAudience>(emptyMailingAudience);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [subscriberConfirmed, setSubscriberConfirmed] = useState(false);
  useEffect(() => { setSubscriberConfirmed(false); }, [subject, body, richDoc, audience]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    loadNewsletterDraft().then(data => {
      if (!active) return;
      setSaved(data); setSubject(data.subject); setBody(data.body);
      setRichDoc(data.richDoc || textEmailDocument(data.body));
      setAudience(data.audience || emptyMailingAudience());
    }).catch(err => { if (active) setError(callableErrorMessage(err, 'Could not load newsletter draft.')); });
    return () => { active = false; };
  }, [isAdmin]);
  if (!isAdmin) return null;
  const dirty = subject !== saved?.subject || body !== saved?.body || JSON.stringify(richDoc) !== JSON.stringify(saved?.richDoc || textEmailDocument(saved?.body || '')) || JSON.stringify(audience) !== JSON.stringify(saved?.audience || emptyMailingAudience());
  let previewHtml = '', formatError = '';
  try { previewHtml = emailDocumentHtml(richDoc); } catch (err) { formatError = (err as Error).message; }
  const unresolved = saved?.lastTest && ['pending', 'unknown'].includes(saved.lastTest.status);
  const subscriberBlocked = !saved?.subscriberSendingEnabled || !saved.revision || audience.topic !== 'newsletters'
    || (!audience.contactIds.length && !audience.groupIds.length)
    || (saved.lastSend && (saved.lastSend.revision === saved.revision || ['pending', 'unknown'].includes(saved.lastSend.status)));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!saved || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage(''); setConfirmed(false);
    try {
      const result = await saveNewsletterDraft({ subject, body, richDoc: validateEmailDocument(richDoc), audience, revision: saved.revision });
      setSaved({ ...saved, ...result }); setSubject(result.subject); setBody(result.body);
      setRichDoc(result.richDoc || textEmailDocument(result.body));
      setAudience(result.audience || emptyMailingAudience());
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
  async function sendToSubscribers() {
    if (!saved || dirty || !subscriberConfirmed || subscriberBlocked || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage(''); setSubscriberConfirmed(false);
    try {
      const lastSend = await sendNewsletter(saved.revision);
      setSaved(current => current ? { ...current, lastSend } : current);
      setMessage(lastSend.message);
    } catch (err) {
      setError(callableErrorMessage(err, 'Could not confirm the newsletter result. Reload and check Brevo before trying again.'));
      try { setSaved(await loadNewsletterDraft()); }
      catch { setSaved(current => current ? { ...current, subscriberSendingEnabled: false } : current); }
    } finally { busyRef.current = false; setBusy(false); }
  }
  return (
    <section aria-labelledby="newsletter-heading" className="space-y-4 rounded-2xl bg-white p-6 shadow-lg">
      <h2 id="newsletter-heading" className="text-xl font-bold text-gray-800">Newsletter editor</h2>
      <p className="text-sm text-gray-700">Save a shared draft, preview it, and email a test to yourself. Sending to subscribers requires a separate confirmation below.</p>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
      <p role="status" aria-live="polite" className="text-sm text-emerald-800">{message}</p>
      {!saved ? <p>{error ? 'Reload this page to try again.' : 'Loading newsletter…'}</p> : <>
        <p className="text-sm text-gray-700">From: {saved.sender.name} &lt;{saved.sender.email}&gt;</p>
        {!saved.configured && <p className="text-amber-900">The Brevo API connection is not configured for this backend. Drafts can still be saved.</p>}
        <form onSubmit={save} className="space-y-4">
          <MailingAudiencePicker value={audience} contacts={mailingList} groups={groups} disabled={busy}
            onChange={value => { setAudience(value); setConfirmed(false); }} />
          <label className="block font-medium text-gray-800">Newsletter subject
            <input value={subject} maxLength={150} required disabled={busy}
              onChange={e => { setSubject(e.target.value); setConfirmed(false); }}
              className="mt-1 w-full rounded-lg border border-gray-400 p-3" />
          </label>
          <NewsletterEditor value={richDoc} disabled={busy} onChange={(doc, text) => { setRichDoc(doc); setBody(text); setConfirmed(false); }} />
          {formatError && <p role="alert" className="text-red-800">{formatError}</p>}
          <button type="submit" disabled={busy || !dirty || !subject.trim() || !body.trim() || !!formatError}
            className="rounded-lg bg-emerald-800 px-4 py-3 font-medium text-white disabled:opacity-50">{busy ? 'Working…' : 'Save newsletter draft'}</button>
          {dirty && <p className="text-sm text-amber-900">Unsaved changes. Save before sending a test.</p>}
        </form>
        <section aria-label="Newsletter preview" className="space-y-3 rounded-xl border border-gray-300 bg-stone-50 p-5 break-words">
          <p className="text-sm font-medium">TEST PREVIEW — not sent to subscribers</p>
          <h3 className="text-lg font-bold">{subject || 'Your subject'}</h3>
          {/* HTML is produced only by the shared strict email-document renderer. */}
          <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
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
        <section aria-label="Send newsletter to subscribers" className="space-y-3 rounded-xl border border-emerald-800 p-4">
          <h3 className="font-bold">Send to subscribers</h3>
          {!saved.subscriberSendingEnabled ? <p>Subscriber delivery is paused until provider setup and privacy checks are complete.</p> : <>
            <p>Up to 200 eligible addresses per send. Newsletter opt-outs and provider blocks are checked again before sending. Event reminders are separate.</p>
            <label className="flex items-start gap-3">
              <input type="checkbox" checked={subscriberConfirmed} disabled={busy || dirty || !!subscriberBlocked}
                onChange={event => setSubscriberConfirmed(event.target.checked)} />
              I have reviewed the saved newsletter and selected recipients. Send this newsletter to those subscribers.
            </label>
            <button type="button" onClick={sendToSubscribers} disabled={busy || dirty || !subscriberConfirmed || !!subscriberBlocked}
              className="rounded-lg bg-emerald-800 px-4 py-3 font-medium text-white disabled:opacity-50">Send newsletter to selected subscribers</button>
          </>}
          {saved.lastSend && <div aria-label="Last newsletter send">
            <p>Last send: {saved.lastSend.status} · draft revision {saved.lastSend.revision} · up to {saved.lastSend.count} recipients</p>
            <p>{saved.lastSend.message}</p>
            {saved.lastSend.campaignId && <p>Subscriber campaign ID: {saved.lastSend.campaignId}</p>}
            {['pending', 'unknown'].includes(saved.lastSend.status) && <p role="alert">Result unconfirmed. Check Brevo before another send; automatic resending is blocked.</p>}
          </div>}
        </section>
        {saved.schedulingEnabled && <AdminEmailSchedules draftRevision={saved.revision} disabled={busy || dirty || !saved.configured || !saved.revision} recipient={saved.testRecipient} />}
      </>}
    </section>
  );
}
