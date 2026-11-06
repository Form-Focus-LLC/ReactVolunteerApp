import { useRef, useState } from 'react';
import { GUEST_CONSENT_VERSION, GUEST_CONSENT_LABEL, GUEST_LIABILITY_PARAGRAPHS,
  GIVEPULSE_TERMS_URL, GIVEPULSE_POLICIES_URL, GIVEPULSE_LIABILITY_URL,
  guestRegistrationWindow, validateGuestName } from '@watershed/shared';
import { downloadGuestReceipt, newGuestReceipt, submitGuestEventRegistration } from '../../services/guestEvents';
import { callableErrorMessage } from '../../libs/callables';
import AppLink from '../shared/AppLink';

export default function GuestEventSignup({ event }: { event: Record<string, any> }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receiptError, setReceiptError] = useState('');
  const [success, setSuccess] = useState<{ id: string; submittedAt: string } | null>(null);
  const receipt = useRef<ReturnType<typeof newGuestReceipt> | null>(null);
  const pending = useRef(false);
  const unavailable = guestRegistrationWindow(event);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current || success) return;
    setError('');
    let first: string, last: string;
    try { first = validateGuestName(firstName); last = validateGuestName(lastName); }
    catch (failure) { setError((failure as Error).message); return; }
    if (!consent) { setError('Please review and agree to the terms, policies, and liability release.'); return; }
    pending.current = true; setBusy(true);
    try {
      receipt.current ??= newGuestReceipt();
      const result = await submitGuestEventRegistration({ ...receipt.current, eventId: event.id,
        firstName: first, lastName: last, consent: true, consentVersion: GUEST_CONSENT_VERSION });
      setSuccess(result.data as { id: string; submittedAt: string });
      setFirstName(''); setLastName('');
    } catch (failure) { setError(callableErrorMessage(failure, 'Could not confirm your registration. Retry here with the same name, or contact the organizer.')); }
    finally { pending.current = false; setBusy(false); }
  }

  const field = 'mt-1 block w-full rounded-lg border border-gray-300 p-3';
  return <section aria-labelledby="guest-signup-heading" className="space-y-4 rounded-2xl border border-gray-200 bg-white p-6">
    <h2 id="guest-signup-heading" className="text-xl font-bold text-gray-800">Sign up without an account</h2>
    {success ? <div className="space-y-3" role="status">
      <p className="font-semibold text-emerald-800">Your registration has been saved with Friends of Tillery Fields.</p>
      <p>This does not create a GivePulse profile or automatically register you on GivePulse.</p>
      <p>Save this private receipt before leaving. You’ll need it to request deletion without an account.</p>
      <label className="block text-sm">Registration receipt<input className={field} readOnly value={success.id} onFocus={e => e.target.select()} /></label>
      <label className="block text-sm">Private deletion code<input className={`${field} font-mono`} readOnly value={receipt.current?.deletionToken || ''} onFocus={e => e.target.select()} /></label>
      <button type="button" className="rounded-xl bg-teal-700 px-5 py-3 font-semibold text-white" onClick={() => {
        if (!receipt.current) return;
        setReceiptError('');
        try { downloadGuestReceipt({ ...success, deletionToken: receipt.current.deletionToken, eventTitle: event.title || 'Volunteer event', eventDate: event.date }); }
        catch { setReceiptError('The download could not start. Copy the receipt and private deletion code above before leaving.'); }
      }}>Save private receipt</button>
      <p className="text-sm text-gray-600">Downloads a text file to your device. Keep it private: anyone with this receipt and code can request deletion of your registration.</p>
      {receiptError && <p role="alert" className="text-red-700">{receiptError}</p>}
      <p className="text-sm">Submitted {new Date(success.submittedAt).toLocaleString()}.</p>
      <AppLink to="/privacy" className="text-teal-700 underline">Privacy and deletion requests</AppLink>
    </div> : <>
      <p className="text-sm text-gray-600">No account, email address, or email verification is needed. We save your name, event, submission date, and agreement so the organizers can manage attendance and transfer the record to GivePulse if needed.</p>
      {unavailable ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">{unavailable}</p> : <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label>First name<input className={field} autoComplete="given-name" required maxLength={80} disabled={busy} value={firstName} onChange={e => setFirstName(e.target.value)} /></label>
          <label>Last name<input className={field} autoComplete="family-name" required maxLength={80} disabled={busy} value={lastName} onChange={e => setLastName(e.target.value)} /></label>
        </div>
        <div className="space-y-3 rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
          <h3 className="font-semibold">Liability Release Form</h3>
          <p className="flex flex-wrap gap-4">
            <a className="text-teal-700 underline" href={GIVEPULSE_TERMS_URL} target="_blank" rel="noopener noreferrer">GivePulse Terms of Service</a>
            <a className="text-teal-700 underline" href={GIVEPULSE_POLICIES_URL} target="_blank" rel="noopener noreferrer">GivePulse Policies</a>
            <a className="text-teal-700 underline" href={GIVEPULSE_LIABILITY_URL} target="_blank" rel="noopener noreferrer">GivePulse Liability Release</a>
          </p>
          {GUEST_LIABILITY_PARAGRAPHS.map(paragraph => <p key={paragraph} className="leading-relaxed">{paragraph}</p>)}
        </div>
        <label className="flex items-start gap-3"><input type="checkbox" className="mt-1" required checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} /><span>{GUEST_CONSENT_LABEL}</span></label>
        <p className="text-sm text-gray-600">Your name is visible to organizers, not other visitors. <AppLink to="/privacy" className="text-teal-700 underline">How we use your data and handle deletion requests</AppLink>.</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button disabled={busy} className="rounded-xl bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-50">{busy ? 'Saving registration…' : 'Submit guest registration'}</button>
      </form>}
    </>}
  </section>;
}
