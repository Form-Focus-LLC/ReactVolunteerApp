import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyDesktopAdvisories } from '../audit-desktop-release.mjs';

const advisory = { name: 'minimatch', severity: 'moderate', url: 'https://github.com/advisories/GHSA-g3hv-75wg-m249' };
const exception = { expiresAt: '2026-12-02T00:00:00Z', advisories: [{ package: 'minimatch', ...advisory }] };
const now = Date.parse('2026-11-02T00:00:00Z');
const report = () => ({ auditReportVersion: 2, vulnerabilities: {
  minimatch: { severity: 'moderate', via: [advisory] },
  packager: { severity: 'moderate', via: ['minimatch'] },
} });
test('only reviewed advisory chains are permitted and their exception expires', () => {
  assert.equal(verifyDesktopAdvisories(report(), exception, now), 2);
  const cycle = report(); cycle.vulnerabilities.minimatch.via.push('packager');
  assert.equal(verifyDesktopAdvisories(cycle, exception, now), 2);
  cycle.vulnerabilities.minimatch.via = ['packager'];
  assert.throws(() => verifyDesktopAdvisories(cycle, exception, now), /Unreviewed/);
  assert.throws(() => verifyDesktopAdvisories(report(), exception, Date.parse(exception.expiresAt)), /expired/);
  assert.throws(() => verifyDesktopAdvisories({ auditReportVersion: 2, error: {} }, exception, now), /Incomplete/);
  const high = report(); high.vulnerabilities.packager.severity = 'high';
  assert.throws(() => verifyDesktopAdvisories(high, exception, now), /Unreviewed/);
  const unknown = report(); unknown.vulnerabilities.minimatch.via = [{ ...advisory, url: 'https://example.invalid/new' }];
  assert.throws(() => verifyDesktopAdvisories(unknown, exception, now), /Unreviewed/);
});
