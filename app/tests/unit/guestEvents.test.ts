import { describe, expect, it } from 'vitest';
import { DEFAULT_EVENT_REGISTRATION, eventClockTime, guestRegistrationWindow, validateEventRegistration, validateGuestName, validateGuestParty } from '@watershed/shared';

const registration = { ...DEFAULT_EVENT_REGISTRATION, guestEnabled: true, endTime: '12:00', opensAt: '2027-06-01T09:00', closesAt: '2027-06-15T09:30' };
const event = { date: '2027-06-15', time: '10:00', registration };

describe('guest event validation', () => {
  it('keeps Central registration boundaries independent of the viewer timezone', () => {
    expect(guestRegistrationWindow(event, new Date('2027-06-01T13:59:59Z'))).toMatch(/not opened/);
    expect(guestRegistrationWindow(event, new Date('2027-06-01T14:00:00Z'))).toBeNull();
    expect(guestRegistrationWindow(event, new Date('2027-06-15T14:30:00Z'))).toMatch(/closed/);
    expect(guestRegistrationWindow({ ...event, registration: { ...registration, cancelled: true } }, new Date('2027-06-10'))).toMatch(/cancelled/);
  });
  it('rejects invalid calendar dates, DST gaps, overnight events, and reversed registration windows', () => {
    expect(() => validateEventRegistration(registration, '2027-02-30', '10:00')).toThrow();
    expect(() => validateEventRegistration({ ...registration, opensAt: '2027-03-14T02:30' }, event.date, event.time)).toThrow(/skipped or repeated/);
    expect(() => validateEventRegistration({ ...registration, endTime: '09:00' }, event.date, event.time)).toThrow(/after start/);
    expect(() => validateEventRegistration({ ...registration, opensAt: '2027-06-15T10:00' }, event.date, event.time)).toThrow(/open before/);
  });
  it('rejects misleading external URLs and fractional or unbounded capacity', () => {
    for (const givePulseUrl of ['javascript:alert(1)', 'https://www.givepulse.com.evil.test/event/1', 'https://www.givepulse.com/event/1?secret=abc']) {
      expect(() => validateEventRegistration({ ...registration, givePulseUrl }, event.date, event.time)).toThrow();
    }
    for (const participantsNeeded of [0, 1.5, 1001, '20']) expect(() => validateEventRegistration({ ...registration, participantsNeeded }, event.date, event.time)).toThrow();
    expect(eventClockTime('9:00 AM')).toBe('09:00');
    expect(eventClockTime('12:30 PM')).toBe('12:30');
  });
  it('accepts international names without permitting markup or CSV formulas', () => {
    expect(validateGuestName('  Zoë  ')).toBe('Zoë');
    expect(validateGuestName('李')).toBe('李');
    expect(validateGuestName("O’Neil-Smith")).toBe('O’Neil-Smith');
    for (const value of ['', '<script>x</script>', '=HYPERLINK(x)', 'x'.repeat(81)]) expect(() => validateGuestName(value)).toThrow();
  });
  it('requires an email and both agreements for the registrant and every minor', () => {
    const participant = { firstName: 'Jane', lastName: 'Neighbor', email: 'Jane@Example.Test', platformLiability: true, apfWaiver: true, adultMinorRelease: true };
    expect(validateGuestParty({ ...participant, minors: [participant] }).minors[0].email).toBe('jane@example.test');
    for (const email of ['', 'not-an-email', 'name@example.test\nInjected', 'a'.repeat(255)]) expect(() => validateGuestParty({ ...participant, email })).toThrow(/email/);
    expect(() => validateGuestParty({ ...participant, minors: [{ ...participant, apfWaiver: false }] })).toThrow(/all three/);
    expect(() => validateGuestParty({ ...participant, adultMinorRelease: false })).toThrow(/all three/);
    expect(() => validateGuestParty({ ...participant, minors: [{ ...participant, adultMinorRelease: undefined }] })).toThrow(/all three/);
    expect(() => validateGuestParty({ ...participant, minors: Array(11).fill(participant) })).toThrow(/10 minors/);
    expect(() => validateGuestParty({ ...participant, minors: 'invalid' })).toThrow();
  });
});
