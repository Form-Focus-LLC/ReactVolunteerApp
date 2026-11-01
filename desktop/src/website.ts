type WebsiteEnvironment = {
  VITE_PUBLIC_SITE_URL?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_USE_FIREBASE_EMULATORS?: string;
};

export function backendLabel(env: WebsiteEnvironment): string {
  if (env.VITE_USE_FIREBASE_EMULATORS === 'true') return 'Local emulators';
  if (env.VITE_FIREBASE_PROJECT_ID === 'tillerystreettrail-dev') return 'Dev backend';
  if (env.VITE_FIREBASE_PROJECT_ID === 'tillerystreettrail') return 'Production backend';
  return env.VITE_FIREBASE_PROJECT_ID ? `Backend: ${env.VITE_FIREBASE_PROJECT_ID}` : 'Backend not configured';
}
export const backendEnvironment = backendLabel({
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  VITE_USE_FIREBASE_EMULATORS: import.meta.env.VITE_USE_FIREBASE_EMULATORS,
});

/** One destination for sidebar, event and shared public-page links. */
export function websiteBase(env: WebsiteEnvironment): string | null {
  const emulated = env.VITE_USE_FIREBASE_EMULATORS === 'true';
  const configured = env.VITE_PUBLIC_SITE_URL?.trim();
  // Emulator ports vary. Never silently send a local test to a live backend.
  if (emulated && !configured) return null;
  const raw = configured || (env.VITE_FIREBASE_PROJECT_ID ? `https://${env.VITE_FIREBASE_PROJECT_ID}.web.app` : '');
  try {
    const url = new URL(raw);
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return null;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (emulated ? !loopback : url.protocol !== 'https:') return null;
    if (!emulated && env.VITE_FIREBASE_PROJECT_ID === 'tillerystreettrail-dev'
      && !['tillerystreettrail-dev.web.app', 'tillerystreettrail-dev.firebaseapp.com'].includes(url.hostname)
      && !/^tillerystreettrail-dev--[a-z0-9-]+\.web\.app$/.test(url.hostname)) return null;
    return url.origin;
  } catch { return null; }
}

export const publicWebsite = websiteBase({
  VITE_PUBLIC_SITE_URL: import.meta.env.VITE_PUBLIC_SITE_URL,
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  VITE_USE_FIREBASE_EMULATORS: import.meta.env.VITE_USE_FIREBASE_EMULATORS,
});
