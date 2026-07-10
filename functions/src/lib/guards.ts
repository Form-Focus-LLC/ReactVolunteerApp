import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

export function requireAuth(request: CallableRequest) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'You must be signed in.');
  }
  return { uid: request.auth.uid, token: request.auth.token };
}

export function requireAdmin(request: CallableRequest) {
  const auth = requireAuth(request);
  if (auth.token.admin !== true) {
    throw new HttpsError('permission-denied', 'Admin access is required.');
  }
  return auth;
}

export function clientIp(request: CallableRequest): string {
  const fwd = request.rawRequest.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  if (Array.isArray(fwd) && fwd.length) return fwd[0];
  return request.rawRequest.ip || 'unknown';
}
