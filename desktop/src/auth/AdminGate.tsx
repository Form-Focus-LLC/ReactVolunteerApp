// desktop/src/auth/AdminGate.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { auth, initDesktopAppCheck } from '../firebase';

type GateState = 'loading' | 'signedOut' | 'notAdmin' | 'ready';

export default function AdminGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    if (!u) { setState('signedOut'); setUser(null); return; }
    try {
      const { claims } = await u.getIdTokenResult(true);
      if (claims.admin !== true) {
        setUser(null);
        await signOut(auth);
        setState('notAdmin');
        return;
      }
      initDesktopAppCheck(u);
      setError('');
      setUser(u);
      setState('ready');
    } catch {
      setUser(null);
      await signOut(auth).catch(() => undefined);
      setState('signedOut');
      setError('Could not verify administrator access. Please try again.');
    }
  }), []);

  if (state === 'ready' && user) return <>{children}</>;
  if (state === 'loading') return <p className="p-10 text-gray-500">Checking credentials…</p>;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-800">
      <form
        className="w-80 space-y-3 rounded-2xl bg-white p-6 shadow-xl"
        onSubmit={async (e) => {
          e.preventDefault(); setError(''); setState('loading');
          try { await signInWithEmailAndPassword(auth, email, password); }
          catch { setState('signedOut'); setError('Sign-in failed. Check your email and password.'); }
        }}
      >
        <h1 className="text-lg font-bold text-gray-800">Admin Console</h1>
        {state === 'notAdmin' && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
            This account does not have admin access.
          </p>
        )}
        <input type="email" required value={email} onChange={e => setEmail(e.target.value)}
          placeholder="Email" className="w-full rounded-lg border px-3 py-2" />
        <input type="password" required value={password} onChange={e => setPassword(e.target.value)}
          placeholder="Password" className="w-full rounded-lg border px-3 py-2" />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button className="w-full rounded-xl bg-teal-500 py-2.5 font-semibold text-white hover:bg-teal-600">
          Sign in
        </button>
      </form>
    </div>
  );
}
