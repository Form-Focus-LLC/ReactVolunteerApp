// Public listings are server-filtered; bytes use the authorized content
// callable. This does not publish previously private/unlisted records.
export const PUBLIC_DOCUMENTS_ENABLED = true;

export const DEVELOPMENT_PREVIEW = import.meta.env.VITE_FIREBASE_PROJECT_ID === 'tillerystreettrail-dev';

// Never enabled on hosted previews or production, even if one flag is set wrong.
export const LOCAL_EMAIL_TEST_MODE = import.meta.env.VITE_LOCAL_EMAIL_AUTO_VERIFY === 'true'
  && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true'
  && import.meta.env.VITE_FIREBASE_PROJECT_ID === 'demo-watershed'
  && import.meta.env.VITE_FIREBASE_EMULATOR_HOST === '127.0.0.1';
