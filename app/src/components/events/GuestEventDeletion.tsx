import { useRef, useState } from 'react';
import { requestGuestEventDeletion } from '../../services/guestEvents';
import { callableErrorMessage } from '../../libs/callables';

export default function GuestEventDeletion() {
  const [id, setId] = useState('');
  const [deletionToken, setToken] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current || !confirmed) return;
    pending.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const result = await requestGuestEventDeletion({ id: id.trim(), deletionToken: deletionToken.trim(), confirmed: true });
      setMessage((result.data as { message: string }).message); setToken(''); setConfirmed(false);
    } catch (failure) { setError(callableErrorMessage(failure, 'Could not submit the deletion request. Please try again.')); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section id="guest-registration-deletion" aria-labelledby="guest-deletion-heading" className="space-y-3 rounded-xl border border-gray-200 p-4">
    <h2 id="guest-deletion-heading" className="text-lg font-semibold text-gray-800">Delete a guest event registration</h2>
    <p>Use the receipt and private deletion code shown after sign-up. No account or email verification is required. Organizers review matching requests and remove the local record, including email addresses and all minors added to that registration. Requested records are excluded from new exports.</p>
    <form onSubmit={submit} className="space-y-3">
      <label className="block">Registration receipt<input required pattern="[a-f0-9]{32}" maxLength={32} className="mt-1 block w-full rounded border p-2" value={id} disabled={busy} onChange={e => setId(e.target.value)} autoComplete="off" /></label>
      <label className="block">Private deletion code<input required pattern="[a-f0-9]{64}" maxLength={64} className="mt-1 block w-full rounded border p-2" value={deletionToken} disabled={busy} onChange={e => setToken(e.target.value)} autoComplete="off" /></label>
      <label className="flex items-start gap-2"><input type="checkbox" required checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} className="mt-1" />I want the organizers to delete this guest registration and all minors included in it.</label>
      {message && <p role="status" className="text-emerald-800">{message}</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button disabled={busy || !confirmed} className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Request deletion'}</button>
    </form>
    <p>If you lost the receipt, email <a className="underline text-teal-700" href="mailto:tilleryvolunteeradmin@gmail.com?subject=Guest%20event%20registration%20deletion">tilleryvolunteeradmin@gmail.com</a> with your name, event, and approximate sign-up date. The organizer may ask for more information to find and verify your record. If it was transferred to GivePulse or the City, ask the organizer to coordinate removal of those copies too.</p>
  </section>;
}
