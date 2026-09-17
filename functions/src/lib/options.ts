import type { CallableOptions } from 'firebase-functions/v2/https';
import { runtimeConfig } from '../generatedConfig';

const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true';

const allowedOrigins: (string | RegExp)[] = [
  'https://tillerystreettrail.web.app',
  'https://tillerystreettrail.firebaseapp.com',
  /^https:\/\/tillerystreettrail--[a-z0-9-]+\.web\.app$/,
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  'app://admin-desktop',  
];

export const callableOptions: CallableOptions = {
  region: runtimeConfig.region,
  enforceAppCheck: !isEmulator, // hard-enforced in prod, relaxed for local/CI
  cors: allowedOrigins,
};