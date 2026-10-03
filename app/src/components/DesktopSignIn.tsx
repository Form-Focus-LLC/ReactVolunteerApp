import { useState } from 'react';
import { getToken } from 'firebase/app-check';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { appCheck, auth, functions } from '../firebase';
import { desktopSignInError } from '../libs/desktopSignInError';
import { desktopAttestationExpiry } from '../libs/desktopAttestationExpiry';

export default function DesktopSignIn() {
  const params = new URLSearchParams(window.location.search);
  const port = Number(params.get('port'));
  const state = params.get('state') || '';
  const valid = Number.isInteger(port) && port > 0 && port <= 65_535 && /^[a-f0-9]{64}$/.test(state);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="public-site-theme min-h-screen flex items-center justify-center bg-gray-100 p-6">
      <form className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-lg space-y-4" onSubmit={async event => {
        event.preventDefault();
        if (!valid || busy) return;
        setBusy(true); setError('');
        let stage = 'Application verification';
        try {
          if (!appCheck) throw new Error('App verification is unavailable.');
          // Acquire attestation before any Auth request, including the desktop handoff.
          const attestation = await getToken(appCheck, true);
          stage = 'Browser sign-in';
          await signInWithEmailAndPassword(auth, email.trim(), password);
          setPassword('');
          stage = 'Administrator handoff';
          const issue = httpsCallable<null, { customToken: string }>(functions, 'issueDesktopSignInToken');
          const { data } = await issue(null);
          const expiresAt = desktopAttestationExpiry(attestation.token);
          const relay = document.createElement('form');
          relay.method = 'POST';
          relay.action = `http://127.0.0.1:${port}/callback`;
          for (const [name, value] of Object.entries({ state, customToken: data.customToken, appCheckToken: attestation.token, expiresAt: String(expiresAt) })) {
            const field = document.createElement('input');
            field.type = 'hidden'; field.name = name; field.value = value; relay.append(field);
          }
          document.body.append(relay);
          relay.submit();
        } catch (failure) {
          setBusy(false);
          setPassword('');
          setError(desktopSignInError(failure, stage));
        }
      }}>
        <h1 className="text-2xl font-semibold">Sign into the desktop app</h1>
        <p className="text-sm text-gray-600">Use your Tillery Street administrator account. This connects the desktop app you just opened.</p>
        {!valid && <p role="alert">Open this page using “Sign in with browser” in the desktop application.</p>}
        <label className="block">Email<input className="block w-full border rounded px-3 py-2" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="block">Password<input className="block w-full border rounded px-3 py-2" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button disabled={!valid || busy} className="w-full bg-teal-700 text-white rounded px-3 py-2 disabled:opacity-50">{busy ? 'Connecting…' : 'Sign in and connect desktop'}</button>
      </form>
    </main>
  );
}
