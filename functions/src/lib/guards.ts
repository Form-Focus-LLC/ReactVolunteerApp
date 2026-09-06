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

// App Check is enforced by `callableOptions` in deployed environments; the
// emulator relaxes it so local/CI runs work. This helper lets individual
// callables (guest poll voting, in particular) state the requirement
// explicitly and fail closed if the platform ever stops enforcing it.
export function requireAppCheck(request: CallableRequest): void {
  if (process.env.FUNCTIONS_EMULATOR === 'true') return;
  if (!request.app) {
    throw new HttpsError('failed-precondition', 'App Check verification is required.');
  }
}
