export const PRODUCTION_PROJECT_ID = 'tillerystreettrail';
export const PRODUCTION_SITE_HOST = 'tillerystreetvolunteers.org';
export const PRODUCTION_WWW_HOST = `www.${PRODUCTION_SITE_HOST}`;
export const PRODUCTION_SITE_URL = `https://${PRODUCTION_SITE_HOST}`;
export const PRODUCTION_SITE_ORIGINS = [
  PRODUCTION_SITE_URL,
  `https://${PRODUCTION_WWW_HOST}`,
] as const;
