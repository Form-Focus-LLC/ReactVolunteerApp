import { describe, expect, it } from 'vitest';
import { websiteBase, backendLabel } from './website';

describe('desktop website destination', () => {
  it('labels backend identity independently from network connectivity', () => {
    expect(backendLabel({ VITE_FIREBASE_PROJECT_ID: 'tillerystreettrail-dev' })).toBe('Dev backend');
    expect(backendLabel({ VITE_FIREBASE_PROJECT_ID: 'tillerystreettrail' })).toBe('Production backend');
    expect(backendLabel({ VITE_FIREBASE_PROJECT_ID: 'tillerystreettrail-dev', VITE_USE_FIREBASE_EMULATORS: 'true' })).toBe('Local emulators');
    expect(backendLabel({})).toBe('Backend not configured');
  });
  const dev = { VITE_FIREBASE_PROJECT_ID: 'tillerystreettrail-dev', VITE_USE_FIREBASE_EMULATORS: 'false' };
  it('uses the exact configured dev preview instead of production or the main dev channel', () => {
    expect(websiteBase({ ...dev, VITE_PUBLIC_SITE_URL: 'https://tillerystreettrail-dev--csv-pdf-review-x0yr2hlb.web.app/' })).toBe('https://tillerystreettrail-dev--csv-pdf-review-x0yr2hlb.web.app');
    expect(websiteBase(dev)).toBe('https://tillerystreettrail-dev.web.app');
    expect(websiteBase({ ...dev, VITE_PUBLIC_SITE_URL: 'https://tillerystreettrail.web.app' })).toBeNull();
  });
  it('requires an explicit loopback site for emulators and never falls back to a live backend', () => {
    const local = { ...dev, VITE_USE_FIREBASE_EMULATORS: 'true' };
    expect(websiteBase(local)).toBeNull();
    expect(websiteBase({ ...local, VITE_PUBLIC_SITE_URL: 'https://tillerystreettrail-dev.web.app' })).toBeNull();
    expect(websiteBase({ ...local, VITE_PUBLIC_SITE_URL: 'http://127.0.0.1:4187' })).toBe('http://127.0.0.1:4187');
  });
  it('does not open credentials or non-web protocols', () => {
    for (const url of ['javascript:alert(1)', 'file:///tmp/page', 'https://user:password@tillerystreettrail-dev.web.app']) {
      expect(websiteBase({ ...dev, VITE_PUBLIC_SITE_URL: url })).toBeNull();
    }
  });
});
