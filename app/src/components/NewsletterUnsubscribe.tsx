import { logError } from '../utils/logError';
import { useState } from 'react';

export default function NewsletterUnsubscribe() {
  const [token] = useState(() => window.location.hash.slice(1));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const valid = /^[a-f0-9]{64}$/.test(token);
  async function unsubscribe() {
    if (!valid || busy || done) return;
    setBusy(true); setError('');
    try {
      const project = import.meta.env.VITE_FIREBASE_PROJECT_ID;
      const base = import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true'
        ? `http://${import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1'}:${import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT || '5001'}/${project}/us-central1`
        : `https://us-central1-${project}.cloudfunctions.net`;
      const response = await fetch(`${base}/unsubscribeNewsletter`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }),
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000),
      });
      if (!response.ok || (await response.json()).ok !== true) throw new Error('Preference not confirmed');
      setDone(true);
      window.history.replaceState(null, '', window.location.pathname);
    } catch (failure) { void logError(failure, 'NewsletterUnsubscribe-unsubscribe', { operation: 'NewsletterUnsubscribe.unsubscribe', source: 'app/src/components/NewsletterUnsubscribe.tsx' }); setError('We could not confirm your unsubscribe. Please try again.'); }
    finally { setBusy(false); }
  }
  return <main className="public-site-theme min-h-screen grid place-items-center bg-stone-50 p-6">
    <section className="max-w-lg space-y-5 rounded-xl bg-white p-8 shadow">
      <h1 className="text-2xl font-bold">Newsletter preferences</h1>
      {done ? <p role="status">You’ve been unsubscribed from newsletters. Separately requested event reminders are unchanged.</p>
        : !valid ? <p role="alert">Open the unsubscribe link in your newsletter to change your preference.</p>
          : <><p>Stop receiving Friends of Tillery Fields newsletters? Separately requested event reminders will stay enabled.</p>
            <button disabled={busy} onClick={unsubscribe} className="rounded-lg bg-emerald-800 px-4 py-3 text-white disabled:opacity-50">{busy ? 'Saving…' : 'Unsubscribe from newsletters'}</button></>}
      {error && <p role="alert">{error}</p>}
      <a href="/" className="block underline">Return to the website</a>
    </section>
  </main>;
}
