// functions/src/callables/desktopAppCheck.ts
import { onRequest } from 'firebase-functions/v2/https';
import { getAppCheck } from 'firebase-admin/app-check';
import { adminAuth } from '../lib/firebaseAdmin';
import { runtimeConfig } from '../generatedConfig';

// The desktop client reuses the existing web app registration. Only a signed-in
// administrator can mint a short-lived token for that app id.
const DESKTOP_APP_ID = runtimeConfig.desktopAppId;

const allowedOrigins = [
  'app://admin-desktop',
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
];

export const issueDesktopAppCheckToken = onRequest(
  { region: runtimeConfig.region, cors: allowedOrigins },
  async (req, res) => {
    if (req.method !== 'POST') { res.status(405).end(); return; }
    try {
      const header = String(req.headers.authorization || '');
      const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!idToken) { res.status(401).json({ error: 'missing-token' }); return; }
      const decoded = await adminAuth.verifyIdToken(idToken, true); // checkRevoked
      if (decoded.admin !== true) { res.status(403).json({ error: 'not-admin' }); return; }
      const result = await getAppCheck().createToken(DESKTOP_APP_ID, { ttlMillis: 30 * 60 * 1000 });
      res.json({ token: result.token, ttlMillis: result.ttlMillis });
    } catch {
      res.status(401).json({ error: 'invalid-token' });
    }
  },
);
