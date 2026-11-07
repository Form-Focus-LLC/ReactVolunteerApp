import { useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { APF_WAIVER_PATH, APF_WAIVER_LABEL, ADULT_MINOR_RELEASE_LABEL, PLATFORM_LIABILITY_LABEL, GUEST_CONSENT_VERSION,
  GIVEPULSE_LIABILITY_URL, MAX_GUEST_MINORS, guestRegistrationWindow, validateGuestParty,
  type GuestParticipant } from '@watershed/shared';
import { downloadGuestReceipt, newGuestReceipt, submitGuestEventRegistration } from '../../services/guestEvents';
import { callableErrorMessage } from '../../libs/callables';
import AppLink from '../shared/AppLink';

const blankParticipant = (): GuestParticipant => ({ firstName: '', lastName: '', email: '', platformLiability: false, apfWaiver: false, adultMinorRelease: false });
const field = 'mt-1 block w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-3';

function ParticipantFields({ value, onChange, disabled, name }: {
  value: GuestParticipant; onChange: (value: GuestParticipant) => void; disabled: boolean; name: string;
}) {
  return <fieldset disabled={disabled} aria-label={name} className="min-w-0 space-y-4">
    <legend className="mb-3 font-semibold text-gray-800">{name}</legend>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="min-w-0 text-sm">First Name<input className={field} autoComplete="given-name" required maxLength={80} value={value.firstName} onChange={e => onChange({ ...value, firstName: e.target.value })} /></label>
      <label className="min-w-0 text-sm">Last Name<input className={field} autoComplete="family-name" required maxLength={80} value={value.lastName} onChange={e => onChange({ ...value, lastName: e.target.value })} /></label>
    </div>
    <label className="block text-sm">Email<input type="email" className={field} autoComplete="email" required maxLength={254} value={value.email} onChange={e => onChange({ ...value, email: e.target.value })} /></label>
    <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1.5 shrink-0" required aria-label={PLATFORM_LIABILITY_LABEL} checked={value.platformLiability} onChange={e => onChange({ ...value, platformLiability: e.target.checked })} /><span>I agree to the <a className="text-teal-700 underline underline-offset-2" href={GIVEPULSE_LIABILITY_URL} target="_blank" rel="noopener noreferrer">Platform Liability Release</a></span></label>
    <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1.5 shrink-0" required aria-label={APF_WAIVER_LABEL} checked={value.apfWaiver} onChange={e => onChange({ ...value, apfWaiver: e.target.checked })} /><span>I agree to the <a className="text-teal-700 underline underline-offset-2" href={GIVEPULSE_LIABILITY_URL} target="_blank" rel="noopener noreferrer">APF Volunteer Liability Waiver</a></span></label>
    <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1.5 shrink-0" required aria-label={ADULT_MINOR_RELEASE_LABEL} checked={value.adultMinorRelease} onChange={e => onChange({ ...value, adultMinorRelease: e.target.checked })} /><span>I agree to the <a className="text-teal-700 underline underline-offset-2" href={APF_WAIVER_PATH} target="_blank" rel="noopener noreferrer">Adult and Minor Liability Waiver and Photo Release form</a> (required for everyone).</span></label>
  </fieldset>;
}

export default function GuestEventSignup({ event }: { event: Record<string, any> }) {
  const [participant, setParticipant] = useState(blankParticipant);
  const [minors, setMinors] = useState<Array<GuestParticipant & { key: number }>>([]);
  const nextMinor = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receiptError, setReceiptError] = useState('');
  const [success, setSuccess] = useState<{ id: string; submittedAt: string; participantCount?: number } | null>(null);
  const receipt = useRef<ReturnType<typeof newGuestReceipt> | null>(null);
  const pending = useRef(false);
  const unavailable = guestRegistrationWindow(event);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current || success) return;
    setError('');
    let party: ReturnType<typeof validateGuestParty>;
    try { party = validateGuestParty({ ...participant, minors }); }
    catch (failure) { setError((failure as Error).message); return; }
    pending.current = true; setBusy(true);
    try {
      receipt.current ??= newGuestReceipt();
      const result = await submitGuestEventRegistration({ ...receipt.current, eventId: event.id,
        ...party.participant, minors: party.minors, consentVersion: GUEST_CONSENT_VERSION });
      setSuccess(result.data as NonNullable<typeof success>);
      setParticipant(blankParticipant()); setMinors([]);
    } catch (failure) { setError(callableErrorMessage(failure, 'Could not confirm your registration. Retry with the same details, or contact the organizer.')); }
    finally { pending.current = false; setBusy(false); }
  }

  return <section aria-labelledby="guest-signup-heading" className="min-w-0 space-y-5 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
    <h2 id="guest-signup-heading" className="text-2xl font-semibold text-gray-800">Register here</h2>
    {success ? <div className="space-y-4" role="status">
      <p className="font-semibold text-emerald-800">Your registration has been saved with Friends of Tillery Fields.</p>
      <p>{success.participantCount || 1} participant{(success.participantCount || 1) === 1 ? '' : 's'} registered. This does not create a GivePulse profile.</p>
      <p>Save this private receipt before leaving. You’ll need it to request deletion of this registration, including any minors you added.</p>
      <label className="block text-sm">Registration receipt<input className={field} readOnly value={success.id} onFocus={e => e.target.select()} /></label>
      <label className="block text-sm">Private deletion code<input className={`${field} font-mono`} readOnly value={receipt.current?.deletionToken || ''} onFocus={e => e.target.select()} /></label>
      <button type="button" className="rounded-xl bg-teal-700 px-5 py-3 font-semibold text-white" onClick={() => {
        if (!receipt.current) return;
        setReceiptError('');
        try { downloadGuestReceipt({ ...success, deletionToken: receipt.current.deletionToken, eventTitle: event.title || 'Volunteer event', eventDate: event.date }); }
        catch { setReceiptError('The download could not start. Copy the receipt and private deletion code above before leaving.'); }
      }}>Save private receipt</button>
      <p className="text-sm text-gray-600">Keep the downloaded file private. Anyone with this receipt and code can request deletion.</p>
      {receiptError && <p role="alert" className="text-red-700">{receiptError}</p>}
      <p className="text-sm">Submitted {new Date(success.submittedAt).toLocaleString()}.</p>
      <AppLink to="/privacy" className="text-teal-700 underline">Privacy and deletion requests</AppLink>
    </div> : <>
      <p className="rounded-lg bg-teal-50 p-3 text-sm font-medium text-teal-800">All entries are required by GivePulse. Complete every field and all three agreements for each participant.</p>
      <p className="text-sm leading-6 text-gray-600">No account or email verification is needed. Email is used for event coordination, not newsletter signup.</p>
      {unavailable ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">{unavailable}</p> : <form onSubmit={submit} className="space-y-6">
        <ParticipantFields name="Your details" value={participant} onChange={setParticipant} disabled={busy} />
        {minors.map((minor, index) => <div key={minor.key} className="min-w-0 space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
          <div className="flex justify-end"><button type="button" disabled={busy} aria-label={`Remove minor ${index + 1}`} className="flex items-center gap-1 text-sm text-gray-600 hover:text-red-700" onClick={() => setMinors(values => values.filter(value => value.key !== minor.key))}><X size={16} aria-hidden="true" />Remove</button></div>
          <p className="text-sm text-gray-600">A parent or legal guardian must complete these fields and agree on the minor’s behalf. You may use the parent or guardian’s email.</p>
          <ParticipantFields name={`Minor ${index + 1}`} value={minor} disabled={busy} onChange={value => setMinors(values => values.map(item => item.key === minor.key ? { ...value, key: minor.key } : item))} />
        </div>)}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
          <p className="text-sm text-gray-600">{minors.length + 1} participant{minors.length ? 's' : ''}</p>
          <button type="button" disabled={busy || minors.length >= MAX_GUEST_MINORS} onClick={() => setMinors(values => [...values, { ...blankParticipant(), key: nextMinor.current++ }])} className="inline-flex items-center gap-2 rounded-xl border border-teal-700 px-4 py-2 text-sm font-semibold text-teal-700 disabled:opacity-50"><Plus size={18} aria-hidden="true" />Add a minor</button>
        </div>
        <p className="text-sm text-gray-600">Registration details are private to organizers. <AppLink to="/privacy" className="text-teal-700 underline">Data use and deletion requests</AppLink>.</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-50 sm:w-auto">{busy ? 'Saving registration…' : 'Submit registration'}</button>
      </form>}
    </>}
  </section>;
}
