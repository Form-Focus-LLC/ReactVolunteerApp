import { describe, expect, it } from 'vitest';
import { trustedClientIp } from '@watershed/shared/src/network';
import {
  sanitizeTelemetryExtras,
  sanitizeTelemetryText,
  sanitizeTelemetryUrl,
  errorDiagnostics,
  sanitizeErrorDiagnostics,
} from '@watershed/shared/src/telemetry';

describe('trustedClientIp', () => {
  it('uses the next-to-last load-balancer value and ignores caller-supplied prefixes', () => {
    expect(trustedClientIp('198.51.100.1, garbage, 203.0.113.8, 35.1.2.3', '10.0.0.1'))
      .toBe('203.0.113.8');
  });

  it('does not trust a single forwarded value and normalizes direct mapped IPv4', () => {
    expect(trustedClientIp('198.51.100.1', '::ffff:127.0.0.1')).toBe('127.0.0.1');
  });
});

describe('telemetry sanitization', () => {
  it('retains a bounded sample of original batch failures', () => {
    const failures = Array.from({ length: 10 }, (_, index) => new Error(`Storage failure ${index}`));
    const diagnostic = errorDiagnostics(new AggregateError(failures, 'Cleanup incomplete'));
    expect(diagnostic.causes).toHaveLength(3);
    expect(diagnostic.causes[0].message).toBe('Storage failure 0');
  });
  it('keeps bounded investigation context without request bodies or credentials', () => {
    const cause = new Error('https://name:pass@example.test/api?key=secret Bearer private-token user@example.test');
    const error = Object.assign(new Error('Request failed', { cause }), { code: 'ETIMEDOUT' });
    const diagnostics = errorDiagnostics(error, {
      operation: 'Save newsletter draft', source: 'app/src/components/admin/AdminNewsletter.tsx',
      breadcrumbs: Array.from({ length: 25 }, () => ({ at: 'now', category: 'callable', action: 'saveNewsletterDraft', status: 'failed', route: 'https://example.test/?token=secret#private', durationMs: 123 })),
    });
    const clean = sanitizeErrorDiagnostics({ ...diagnostics, request: { password: 'secret' } });
    expect(clean.operation).toBe('Save newsletter draft');
    expect(clean.error.code).toBe('ETIMEDOUT');
    expect(clean.causes[0].message).toContain('[redacted-email]');
    expect(clean.breadcrumbs).toHaveLength(20);
    expect(JSON.stringify(clean)).not.toMatch(/name:pass|private-token|token=secret|password/);
    expect(sanitizeTelemetryExtras({ operation: 'Save draft', componentStack: 'at Newsletter (app.tsx:4)', body: 'private newsletter' }))
      .toEqual({ operation: 'Save draft', componentStack: 'at Newsletter (app.tsx:4)' });
  });
  it('removes URL credentials, query strings, and fragments', () => {
    expect(sanitizeTelemetryUrl('https://user:pass@example.test/documents?token=secret#page=2'))
      .toBe('https://example.test/documents');
  });

  it('drops identifiers, file names, email addresses, and arbitrary nested extras', () => {
    expect(sanitizeTelemetryExtras({
      feature: 'crash',
      uid: 'user-1',
      email: 'private@example.test',
      fileName: 'medical-record.pdf',
      nested: { token: 'secret' },
    })).toEqual({ feature: 'crash' });
  });

  it('redacts secrets and strips query strings from URLs embedded in messages', () => {
    expect(sanitizeTelemetryText(
      'Failed https://example.test/file.pdf?alt=media&token=secret access_token=topsecret Bearer abc.def-ghi_123 user@example.test abcdefgh.ijklmnop.qrstuvwx',
      500,
    )).toBe('Failed https://example.test/file.pdf access_token=[redacted] Bearer [redacted] [redacted-email] [redacted-jwt]');
  });
});
