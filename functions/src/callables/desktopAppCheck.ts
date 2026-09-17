// functions/src/callables/desktopAppCheck.ts
import { onRequest } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { getAppCheck } from 'firebase-admin/app-check';
import type { DecodedIdToken } from 'firebase-admin/auth';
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

function errorDetails(error: unknown): { code?: string; message: string } {
  if (error instanceof Error) {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
    return { code, message: error.message };
  }
  return { message: String(error) };
}

export const issueDesktopAppCheckToken = onRequest(
  { region: runtimeConfig.region, cors: allowedOrigins },
  async (req, res) => {
    if (req.method !== 'POST') { res.status(405).end(); return; }

    const header = String(req.headers.authorization || '');
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!idToken) { res.status(401).json({ error: 'missing-token' }); return; }

    let decoded: DecodedIdToken;
    try {
      decoded = await adminAuth.verifyIdToken(idToken, true); // checkRevoked
    } catch (error) {
      logger.warn('Desktop App Check ID token verification failed.', errorDetails(error));
      res.status(401).json({ error: 'invalid-token' });
      return;
    }

    if (decoded.admin !== true) { res.status(403).json({ error: 'not-admin' }); return; }

    try {
      const result = await getAppCheck().createToken(DESKTOP_APP_ID, { ttlMillis: 30 * 60 * 1000 });
      res.json({ token: result.token, ttlMillis: result.ttlMillis });
    } catch (error) {
      logger.error('Desktop App Check token minting failed.', errorDetails(error));
      res.status(500).json({ error: 'token-mint-failed' });
    }
  },
);
