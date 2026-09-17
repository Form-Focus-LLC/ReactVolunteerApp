// desktop/src/firebase.ts
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type User } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { CustomProvider, initializeAppCheck, type AppCheck } from 'firebase/app-check';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_DESKTOP_APP_ID || import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);

const useEmulators = import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true';
const host = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1';
if (useEmulators) {
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
  connectStorageEmulator(storage, host, 9199);
}

const functionsRegion = import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1';
const TOKEN_ENDPOINT = import.meta.env.VITE_APPCHECK_TOKEN_ENDPOINT
  || `https://${functionsRegion}-${firebaseConfig.projectId}.cloudfunctions.net/issueDesktopAppCheckToken`;

let appCheck: AppCheck | null = null;

// Call once, immediately after verifying the signed-in user has the admin claim.
// The emulator suite runs with enforceAppCheck off, so this is a no-op there.
export function initDesktopAppCheck(user: User): AppCheck | null {
  if (useEmulators || appCheck) return appCheck;
  appCheck = initializeAppCheck(app, {
    provider: new CustomProvider({
      getToken: async () => {
        const activeUser = auth.currentUser || user;
        if (!activeUser) throw new Error('An administrator must be signed in.');
        const idToken = await activeUser.getIdToken();
        const res = await fetch(TOKEN_ENDPOINT, {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!res.ok) throw new Error(`App Check exchange failed (${res.status})`);
        const data = await res.json();
        return { token: data.token, expireTimeMillis: Date.now() + data.ttlMillis };
      },
    }),
    isTokenAutoRefreshEnabled: true,
  });
  return appCheck;
}
