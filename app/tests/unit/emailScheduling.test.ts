import { describe, it, expect } from 'vitest';
import { centralEmailTime, dayBeforeEventReminder } from '@watershed/shared';
describe('Central email scheduling', () => {
  it('handles winter and summer offsets', () => {
    expect(centralEmailTime('2027-01-10T09:00')).toBe('2027-01-10T15:00:00.000Z');
    expect(centralEmailTime('2027-07-10T09:00')).toBe('2027-07-10T14:00:00.000Z');
  });
  it('rejects nonexistent and ambiguous DST hours', () => {
    expect(() => centralEmailTime('2027-03-14T02:30')).toThrow(/daylight/);
    expect(() => centralEmailTime('2027-11-07T01:30')).toThrow(/daylight/);
  });
  it('rejects invalid calendars and malformed input', () => {
    for (const value of ['2027-02-29T09:00', '2027-02-30T09:00', '2027-13-10T09:00', '', '2027-01-01T24:00']) expect(() => centralEmailTime(value)).toThrow();
    expect(() => dayBeforeEventReminder('2027-02-30')).toThrow();
  });
  it('uses the previous calendar day at 9 AM across DST and year boundaries', () => {
    expect(dayBeforeEventReminder('2027-03-14')).toBe('2027-03-13T15:00:00.000Z');
    expect(dayBeforeEventReminder('2027-03-15')).toBe('2027-03-14T14:00:00.000Z');
    expect(dayBeforeEventReminder('2027-01-01')).toBe('2026-12-31T15:00:00.000Z');
  });
});
