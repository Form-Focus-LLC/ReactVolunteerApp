// desktop/src/auth/AdminGate.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { FirebaseError } from 'firebase/app';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { auth, DesktopAppCheckError, initDesktopAppCheck } from '../firebase';

type GateState = 'loading' | 'signedOut' | 'notAdmin' | 'ready';

function authErrorMessage(error: unknown): string {
  if (!(error instanceof FirebaseError)) return 'Sign-in failed unexpectedly. Please try again.';

  switch (error.code) {
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Firebase rejected that email/password combination.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/user-disabled':
      return 'This Firebase Authentication account is disabled.';
    case 'auth/too-many-requests':
      return 'Firebase temporarily blocked sign-in after too many attempts. Please wait and try again.';
    case 'auth/network-request-failed':
      return 'The desktop app could not reach Firebase Authentication.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is disabled for this Firebase project.';
    case 'auth/unauthorized-domain':
      return 'This development host is not authorized in Firebase Authentication.';
    case 'auth/invalid-api-key':
      return 'The desktop app is using an invalid Firebase API key.';
    default:
      return `Firebase sign-in failed (${error.code}).`;
  }
}

function errorSummary(error: unknown): { code?: string; message: string } {
  if (error instanceof FirebaseError) return { code: error.code, message: error.message };
  if (error instanceof Error) return { message: error.message };
  return { message: String(error) };
}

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
      await initDesktopAppCheck();
      setError('');
      setUser(u);
      setState('ready');
    } catch (err) {
      console.error('[desktop-auth] Administrator verification failed.', errorSummary(err));
      setUser(null);
      await signOut(auth).catch(() => undefined);
      setState('signedOut');
      const appCheckFailure = err instanceof DesktopAppCheckError
        || (err instanceof FirebaseError && err.code.startsWith('appCheck/'));
      setError(appCheckFailure
        ? `Your credentials and admin claim were accepted, but the desktop App Check endpoint could not issue a token${err instanceof DesktopAppCheckError && err.status ? ` (HTTP ${err.status}${err.serverCode ? `: ${err.serverCode}` : ''})` : ''}.`
        : 'Could not verify the administrator claim. Please try again.');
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
          try {
            await signInWithEmailAndPassword(auth, email.trim(), password);
          } catch (err) {
            console.error('[desktop-auth] Firebase sign-in failed.', errorSummary(err));
            setState('signedOut');
            setError(authErrorMessage(err));
          }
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
