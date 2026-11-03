import { logError } from '../../utils/logError';
import { useEffect, useRef, useState } from 'react';
import { Eye, FileText, Mail, Save, LayoutTemplate, ArrowRight } from 'lucide-react';
import FieldNotesEditor from './FieldNotesEditor';
import { validateFieldNotes, fieldNotesText, type FieldNotesDocument } from '../../../../shared/src/fieldNotes';
import { fieldNotesEmail } from '../../../../shared/src/fieldNotesEmail';
import AccessibleDialog from '../shared/AccessibleDialog';
import { saveNewsletterTemplate } from '../../services/newsletterTemplates';
import { validateNewsletterTemplate, type NewsletterTemplateContent } from '../../libs/newsletterTemplates';
import { useApp } from '@runtime/app-context';
import { callableErrorMessage } from '../../libs/callables';
import { loadNewsletterDraft, saveNewsletterDraft, sendNewsletterTest, sendNewsletter, type NewsletterDraft } from '../../services/newsletters';
import AdminEmailSchedules from './AdminEmailSchedules';
import MailingAudiencePicker from './MailingAudiencePicker';
import NewsletterEditor from './NewsletterEditor';
import { textEmailDocument, emailDocumentHtml, emailDocumentText, validateEmailDocument, type EmailNode } from '../../../../shared/src/newsletterDocument';
import { emptyMailingAudience, type MailingAudience, type MailingGroup } from '../../../../shared/src/mailingAudience';

export default function AdminNewsletter({ groups = [], template, onTemplateHandled, onTemplateSaved, onBrowseTemplates }: {
  groups?: MailingGroup[]; template?: NewsletterTemplateContent | null; onTemplateHandled?: () => void;
  onTemplateSaved?: () => void; onBrowseTemplates?: () => void;
}) {
  const { isAdmin, mailingList = [] } = useApp();
  const [saved, setSaved] = useState<NewsletterDraft | null>(null);
  const [subject, setSubject] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [fieldNotes, setFieldNotes] = useState<FieldNotesDocument | null>(null);
  const [phonePreview, setPhonePreview] = useState(false);
  const [step, setStep] = useState<'details' | 'content' | 'review'>('details');
  const [templateCandidate, setTemplateCandidate] = useState<NewsletterTemplateContent | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateError, setTemplateError] = useState('');
  useEffect(() => { if (template) setTemplateCandidate(template); }, [template]);
  const [body, setBody] = useState('');
  const [richDoc, setRichDoc] = useState<EmailNode>(() => textEmailDocument(''));
  const [audience, setAudience] = useState<MailingAudience>(emptyMailingAudience);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [subscriberConfirmed, setSubscriberConfirmed] = useState(false);
  useEffect(() => { setSubscriberConfirmed(false); }, [subject, previewText, body, richDoc, fieldNotes, audience]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    loadNewsletterDraft().then(data => {
      if (!active) return;
      setSaved(data); setSubject(data.subject); setPreviewText(data.previewText || ''); setFieldNotes(data.fieldNotes || null); setBody(data.body);
      setRichDoc(data.richDoc || textEmailDocument(data.body));
      setAudience(data.audience || emptyMailingAudience());
    }).catch(err => { void logError(err, 'AdminNewsletter-action', { operation: 'AdminNewsletter.action', source: 'app/src/components/admin/AdminNewsletter.tsx' }); if (active) setError(callableErrorMessage(err, 'Could not load newsletter draft.')); });
    return () => { active = false; };
  }, [isAdmin]);
  if (!isAdmin) return null;
  const dirty = JSON.stringify(fieldNotes) !== JSON.stringify(saved?.fieldNotes || null) || previewText !== (saved?.previewText || '') || subject !== saved?.subject || body !== saved?.body || JSON.stringify(richDoc) !== JSON.stringify(saved?.richDoc || textEmailDocument(saved?.body || '')) || JSON.stringify(audience) !== JSON.stringify(saved?.audience || emptyMailingAudience());
  let previewHtml = '', formatError = '';
  try { previewHtml = fieldNotes ? fieldNotesEmail(fieldNotes, subject, previewText) : emailDocumentHtml(richDoc); } catch (err) { formatError = (err as Error).message; }
  const unresolved = saved?.lastTest && ['pending', 'unknown'].includes(saved.lastTest.status);
  const subscriberBlocked = !saved?.subscriberSendingEnabled || !saved.revision || audience.topic !== 'newsletters'
    || (!audience.contactIds.length && !audience.groupIds.length)
    || (saved.lastSend && (saved.lastSend.revision === saved.revision || ['pending', 'unknown'].includes(saved.lastSend.status)));

  async function save(event?: React.FormEvent) {
    event?.preventDefault();
    if (!saved || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage(''); setConfirmed(false);
    try {
      const result = await saveNewsletterDraft({ subject, previewText, fieldNotes, body, richDoc: validateEmailDocument(richDoc), audience, revision: saved.revision });
      setSaved({ ...saved, ...result }); setSubject(result.subject); setPreviewText(result.previewText || ''); setFieldNotes(result.fieldNotes || null); setBody(result.body);
      setRichDoc(result.richDoc || textEmailDocument(result.body));
      setAudience(result.audience || emptyMailingAudience());
      setMessage('Draft saved. No email was sent.');
    } catch (err) { void logError(err, 'AdminNewsletter-save', { operation: 'AdminNewsletter.save', source: 'app/src/components/admin/AdminNewsletter.tsx' }); setError(callableErrorMessage(err, 'Could not save the newsletter draft.')); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function test() {
    if (!saved || saved.testSendingEnabled !== true || dirty || !confirmed || unresolved || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage(''); setConfirmed(false);
    try {
      const lastTest = await sendNewsletterTest(saved.revision);
      setSaved(current => current ? { ...current, lastTest } : current);
      setMessage(lastTest.message || 'Test request recorded.');
    } catch (err) { void logError(err, 'AdminNewsletter-test', { operation: 'AdminNewsletter.test', source: 'app/src/components/admin/AdminNewsletter.tsx' });
      setError(callableErrorMessage(err, 'Could not confirm the test result. Reload before trying again.'));
      // A dropped client response may hide a successful send. Do not offer
      // another send until persisted server state has been read back.
      try { setSaved(await loadNewsletterDraft()); }
      catch (failure) { void logError(failure, 'AdminNewsletter-test', { operation: 'AdminNewsletter.test', source: 'app/src/components/admin/AdminNewsletter.tsx' }); setSaved(current => current ? { ...current, configured: false } : current); }
    } finally { busyRef.current = false; setBusy(false); }
  }
  async function sendToSubscribers() {
    if (!saved || dirty || !subscriberConfirmed || subscriberBlocked || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage(''); setSubscriberConfirmed(false);
    try {
      const lastSend = await sendNewsletter(saved.revision);
      setSaved(current => current ? { ...current, lastSend } : current);
      setMessage(lastSend.message);
    } catch (err) { void logError(err, 'AdminNewsletter-sendToSubscribers', { operation: 'AdminNewsletter.sendToSubscribers', source: 'app/src/components/admin/AdminNewsletter.tsx' });
      setError(callableErrorMessage(err, 'Could not confirm the newsletter result. Reload and check Brevo before trying again.'));
      try { setSaved(await loadNewsletterDraft()); }
      catch (failure) { void logError(failure, 'AdminNewsletter-sendToSubscribers', { operation: 'AdminNewsletter.sendToSubscribers', source: 'app/src/components/admin/AdminNewsletter.tsx' }); setSaved(current => current ? { ...current, subscriberSendingEnabled: false } : current); }
    } finally { busyRef.current = false; setBusy(false); }
  }
  let completionError = '';
  if (fieldNotes) { try { validateFieldNotes(fieldNotes, true); if (/\[[^\]]*\]/.test(subject + previewText)) completionError = 'Replace bracketed subject and preview text prompts before sending.'; } catch (err) { completionError = (err as Error).message; } }
  const canSave = !!saved && dirty && !!subject.trim() && !!body.trim() && !formatError;
  const field = 'mt-2 w-full rounded-xl border border-stone-300 bg-white p-3 text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-700';
  const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50';
  function preview() {
    if (fieldNotes) return <section aria-label="Newsletter preview" className="overflow-hidden rounded-2xl border border-stone-200 bg-[#e8e1d5]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white p-4"><h3 className="text-sm font-semibold">Live preview · Field Notes</h3><div role="group" aria-label="Preview width" className="flex gap-2"><button type="button" className={secondary} aria-pressed={!phonePreview} onClick={() => setPhonePreview(false)}>Desktop</button><button type="button" className={secondary} aria-pressed={phonePreview} onClick={() => setPhonePreview(true)}>Phone</button></div></div>
      <div className="flex justify-center overflow-hidden p-2 sm:p-4"><iframe title="Field Notes email preview" sandbox="" referrerPolicy="no-referrer" className="h-[720px] w-full border-0 bg-[#f4f0e8]" style={{ maxWidth: phonePreview ? 375 : 640 }} srcDoc={previewHtml.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src https://tillerystreetvolunteers.org; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;">')} /></div>
    </section>;
    return <section aria-label="Newsletter preview" className="overflow-hidden rounded-2xl border border-stone-200 bg-stone-100">
      <div className="border-b border-stone-200 bg-white px-5 py-3 text-sm"><span className="font-semibold">Email preview</span><span className="ml-2 text-stone-500">No email sent</span></div>
      <div className="m-3 rounded-xl bg-white p-5 sm:m-5 sm:p-7">
        <p className="text-xs text-stone-500">{saved?.sender.name} · {saved?.sender.email}</p>
        <h3 className="mt-3 break-words text-xl font-bold text-stone-900">{subject || 'Your newsletter subject'}</h3>
        {previewText && <p className="mt-1 text-sm text-stone-500">{previewText}</p>}
        <div className="mt-5 break-words text-stone-800" dangerouslySetInnerHTML={{ __html: previewHtml }} />
        {!body.trim() && <p className="py-10 text-center text-sm text-stone-500">Your message and graphics will appear here.</p>}
        <div className="mt-6 border-t border-stone-200 pt-4 text-xs text-stone-500">{saved?.sender.name}<p>Subscriber emails include an unsubscribe link.</p></div>
      </div>
    </section>;
  }
  async function storeTemplate() {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setTemplateError('');
    try {
      await saveNewsletterTemplate(validateNewsletterTemplate({ version: 1, name: templateName, subject, previewText, richDoc, fieldNotes }));
      setSavingTemplate(false); setMessage('Template saved in Templates. No email was sent.'); onTemplateSaved?.();
    } catch (err) { void logError(err, 'AdminNewsletter-storeTemplate', { operation: 'AdminNewsletter.storeTemplate', source: 'app/src/components/admin/AdminNewsletter.tsx' }); setTemplateError(callableErrorMessage(err, 'Could not save the template.')); }
    finally { busyRef.current = false; setBusy(false); }
  }
  return <section aria-labelledby="newsletter-heading" className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
      <div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-800">Mailing / Newsletter</p>
        <h2 id="newsletter-heading" className="mt-2 text-2xl font-bold text-stone-950">Newsletter editor</h2>
        <p className="mt-2 text-sm text-stone-600">{!saved ? 'Loading draft…' : dirty ? 'Unsaved changes' : `Draft saved · revision ${saved.revision}`}
          {saved && !saved.subscriberSendingEnabled && <span className="ml-3 inline-block rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900">Subscriber sending paused</span>}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary} disabled={!saved || busy} onClick={() => setStep('review')}><Eye size={16} aria-hidden="true" />Preview &amp; test</button>
        <button type="button" disabled={busy || !canSave} data-log-action="newsletter.saveDraft" onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"><Save size={16} aria-hidden="true" />{busy ? 'Working…' : 'Save newsletter draft'}</button>
      </div>
    </header>
    <nav aria-label="Newsletter workflow" className="grid gap-2 sm:grid-cols-3">
      {([['details', '1. Details', 'Sender, subject and inbox preview'], ['content', '2. Content', 'Write and format your newsletter'], ['review', '3. Review & send', 'Choose recipients and send a test']] as const).map(([id, label, description]) =>
        <button type="button" key={id} data-log-action={`newsletter.step.${id}`} aria-current={step === id ? 'step' : undefined} disabled={!saved || busy} onClick={() => setStep(id)}
          className={`rounded-xl border p-4 text-left ${step === id ? 'border-emerald-800 bg-emerald-50 text-emerald-950' : 'border-stone-200 bg-white text-stone-700'}`}><span className="block font-semibold">{label}</span><span className="mt-1 block text-xs">{description}</span></button>)}
    </nav>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{error}</p>}
    <p role="status" aria-live="polite" className="text-sm text-emerald-800">{message}</p>
    {saved && <>
      {!saved.configured && <p className="rounded-xl bg-amber-50 p-4 text-amber-950">The email provider is not configured. You can still write and save drafts.</p>}
      {step === 'details' && <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <h3 className="text-lg font-semibold">Content</h3>
          {body.trim() ? preview() : <div className="flex min-h-72 flex-col items-center justify-center rounded-xl bg-stone-50 p-8 text-center">
            <div className="mb-5 rounded-2xl bg-emerald-100 p-5 text-emerald-900"><Mail size={44} aria-hidden="true" /></div>
            <p className="font-semibold text-stone-900">Make something worth opening.</p><p className="mt-2 max-w-xs text-sm text-stone-600">Start with a short update, add a photo, and share what’s next for the neighborhood.</p>
          </div>}
          <div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={() => setStep('content')}><FileText size={16} aria-hidden="true" />{body.trim() ? 'Edit content' : 'Add content'}</button>
            {onBrowseTemplates && <button type="button" className={secondary} onClick={onBrowseTemplates}><LayoutTemplate size={16} aria-hidden="true" />Choose a template</button>}</div>
        </section>
        <form onSubmit={save} className="space-y-5 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <h3 className="text-lg font-semibold">Sending details</h3>
          <label className="block text-sm font-semibold">Sender email<input className={`${field} bg-stone-50`} value={saved.sender.email} readOnly /></label>
          <label className="block text-sm font-semibold">Sender name<input className={`${field} bg-stone-50`} value={saved.sender.name} readOnly /></label>
          <p className="text-xs text-stone-500">Your verified sender is used for every newsletter.</p>
          <label className="block text-sm font-semibold">Newsletter subject<input className={field} maxLength={150} required disabled={busy} value={subject} onChange={event => { setSubject(event.target.value); setConfirmed(false); }} /></label>
          <div><label htmlFor="newsletter-preview-text" className="block text-sm font-semibold">Preview text</label><textarea id="newsletter-preview-text" className={field} rows={3} maxLength={160} disabled={busy} value={previewText} onChange={event => { setPreviewText(event.target.value); setConfirmed(false); }} aria-describedby="newsletter-preview-help" /></div>
          <p id="newsletter-preview-help" className="text-xs text-stone-500">A short summary shown beside the subject in the inbox. Optional · {previewText.length}/160 characters.</p>
          <button type="button" className={secondary} onClick={() => setStep('content')}>Continue to content<ArrowRight size={16} aria-hidden="true" /></button>
        </form>
      </div>}
      <div className={step === 'content' ? 'grid items-start gap-6 xl:grid-cols-2' : 'hidden'}>
        <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6"><h3 className="text-lg font-semibold">Write your newsletter</h3>
          {fieldNotes ? <FieldNotesEditor value={fieldNotes} disabled={busy} onChange={value => { setFieldNotes(value); const text = fieldNotesText(value); setBody(text); setRichDoc(textEmailDocument(text)); setConfirmed(false); }} /> : <NewsletterEditor value={richDoc} disabled={busy} onChange={(doc, text) => { setRichDoc(doc); setBody(text); setConfirmed(false); }} />}
          {formatError && <p role="alert" className="text-red-800">{formatError}</p>}
          <div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={!body.trim() || !!formatError || busy} onClick={() => { setTemplateName(subject || 'Newsletter template'); setTemplateError(''); setSavingTemplate(true); }}>Save as template</button>
            <button type="button" className={secondary} onClick={() => setStep('review')}>Review recipients<ArrowRight size={16} aria-hidden="true" /></button></div>
        </section>{step === 'content' && preview()}
      </div>
      {step === 'review' && <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-5">
          <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6"><h3 className="mb-4 text-lg font-semibold">Recipients</h3>
            <MailingAudiencePicker value={audience} contacts={mailingList} groups={groups} disabled={busy} onChange={value => { setAudience(value); setConfirmed(false); }} /></section>
          <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6"><h3 className="text-lg font-semibold">Send a test to yourself</h3>
            {saved.testSendingEnabled !== true && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Newsletter delivery is paused, including test emails.</p>}
            {dirty && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Unsaved changes. Save before sending a test.</p>}
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy || dirty || !!unresolved || !saved.configured || saved.testSendingEnabled !== true || !saved.revision} onChange={event => setConfirmed(event.target.checked)} />Send one real test email to my verified admin address: {saved.testRecipient}. No subscribers will receive it.</label>
            <button type="button" onClick={test} disabled={busy || dirty || !confirmed || !!unresolved || !saved.configured || saved.testSendingEnabled !== true} className={secondary}>Send test to my email</button>
            {saved.lastTest && <div aria-label="Last newsletter test" className="space-y-1 border-t pt-3 text-sm text-stone-600"><p>Last test: {saved.lastTest.status} · draft revision {saved.lastTest.revision} · {saved.lastTest.to}</p>{saved.lastTest.campaignId && <p>Brevo campaign ID: {saved.lastTest.campaignId}</p>}<p>{saved.lastTest.message}</p>{unresolved && <p role="alert">Test result is unconfirmed. Check Brevo before retrying; automatic resending is blocked.</p>}</div>}
          </section>
          <section aria-label="Send newsletter to subscribers" className="space-y-4 rounded-2xl border border-emerald-800 bg-white p-5 sm:p-6"><h3 className="text-lg font-semibold">Send to subscribers</h3>
            {completionError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{completionError}</p>}
            {!saved.subscriberSendingEnabled ? <p className="text-sm text-stone-600">Subscriber delivery is paused until provider setup and privacy checks are complete.</p> : <>
              <p className="text-sm">Up to 200 eligible addresses per send. Opt-outs and provider blocks are checked again before sending.</p>
              <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={subscriberConfirmed} disabled={busy || dirty || !!subscriberBlocked || !!completionError} onChange={event => setSubscriberConfirmed(event.target.checked)} />I have reviewed the saved newsletter and selected recipients. Send this newsletter to those subscribers.</label>
              <button type="button" className="rounded-xl bg-emerald-900 px-4 py-3 font-semibold text-white disabled:opacity-50" onClick={sendToSubscribers} disabled={busy || dirty || !subscriberConfirmed || !!subscriberBlocked}>Send newsletter to selected subscribers</button>
            </>}
            {saved.lastSend && <div aria-label="Last newsletter send" className="border-t pt-3 text-sm"><p>Last send: {saved.lastSend.status} · draft revision {saved.lastSend.revision} · up to {saved.lastSend.count} recipients</p><p>{saved.lastSend.message}</p>{['pending', 'unknown'].includes(saved.lastSend.status) && <p role="alert">Result unconfirmed. Check Brevo before another send; automatic resending is blocked.</p>}</div>}
          </section>
          {saved.schedulingEnabled && <AdminEmailSchedules draftRevision={saved.revision} disabled={busy || dirty || !saved.configured || !saved.revision} recipient={saved.testRecipient} />}
        </div>{preview()}
      </div>}
    </>}
    {templateCandidate && <AccessibleDialog label="Use newsletter template" onClose={() => { setTemplateCandidate(null); onTemplateHandled?.(); }}><div className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6"><h3 className="text-xl font-semibold">Use “{templateCandidate.name}”?</h3><p>This replaces the current subject and message. Your recipient selection stays the same. Review and save the draft before sending.</p>
      <button type="button" className={secondary} disabled={!saved || busy} onClick={() => { const value = validateNewsletterTemplate(templateCandidate); setSubject(value.subject || subject); setPreviewText(value.previewText); setFieldNotes(value.fieldNotes || null); setRichDoc(value.richDoc); setBody(value.fieldNotes ? fieldNotesText(value.fieldNotes) : emailDocumentText(value.richDoc).trim()); setConfirmed(false); setSubscriberConfirmed(false); setStep('content'); setTemplateCandidate(null); onTemplateHandled?.(); setMessage('Template applied. Review and save your draft. No email was sent.'); }}>Replace draft content</button><button type="button" className={secondary} onClick={() => { setTemplateCandidate(null); onTemplateHandled?.(); }}>Cancel</button></div></AccessibleDialog>}
    {savingTemplate && <AccessibleDialog label="Save newsletter template" onClose={() => { if (!busy) setSavingTemplate(false); }}><div className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6"><h3 className="text-xl font-semibold">Save as a reusable template</h3><label className="block">Template name<input className={field} value={templateName} maxLength={100} disabled={busy} onChange={event => setTemplateName(event.target.value)} /></label><p className="text-sm text-stone-600">Saved privately for administrators. Recipients are not included.</p>{templateError && <p role="alert" className="text-red-800">{templateError}</p>}<button type="button" className={secondary} disabled={busy || !templateName.trim()} onClick={() => void storeTemplate()}>Save template</button><button type="button" className={secondary} disabled={busy} onClick={() => setSavingTemplate(false)}>Cancel</button></div></AccessibleDialog>}
  </section>;
}
