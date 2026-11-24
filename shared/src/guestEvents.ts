import { centralEmailTime } from './emailScheduling';

export const GUEST_CONSENT_VERSION = '2026-11-06-v3';
export const APF_WAIVER_PATH = '/agreements/apf-adult-minor-waiver-e22ec427c44e.pdf';
export const APF_WAIVER_SHA256 = 'e22ec427c44e839ae2ef3cb4f27ff5aea7e9aab78b960aab7d94be19a0764146';
export const MAX_GUEST_MINORS = 10;
export const PLATFORM_LIABILITY_LABEL = 'I agree to the Platform Liability Release';
export const APF_WAIVER_LABEL = 'I agree to the APF Volunteer Liability Waiver';
export const ADULT_MINOR_RELEASE_LABEL = 'I agree to the Adult and Minor Liability Waiver and Photo Release';
export const GIVEPULSE_TERMS_URL = 'https://www.givepulse.com/terms';
export const GIVEPULSE_POLICIES_URL = 'https://www.givepulse.com/policies';
export const GIVEPULSE_LIABILITY_URL = 'https://www.givepulse.com/site/liability';
export const GUEST_CONSENT_LABEL = 'I agree to the GivePulse Terms of Service, Policies, and Liability Release shown here.';
// Transcribed from the owner-provided GivePulse liability release screenshot.
export const GUEST_LIABILITY_PARAGRAPHS = [
  'I understand and recognize the Policies and Terms & Conditions for the services provided by GivePulse.',
  'By registering for this event, I agree to the terms as outlined in the on-line registration. I also agree that if the respective group and GivePulse tapes and/or takes photographs, video, print, case studies, reports or evaluations of this event and/or my presentation, I give permission for the use and public display now and in the future of such for charitable, promotional and educational purposes and waive and release any claim to personal ownership of such.',
  'Therefore, for and in consideration of the respective group and GivePulse allowing me to participate in this opportunity, be it virtual, remote, or in-person, I hereby release, relieve, and hold harmless the respective group, GivePulse, its staff, board members, and representatives from any liability or claim of liability, except such liability or claim of liability as may result from gross negligence on the part of the respective group, GivePulse or local community coordinators.',
  'By registering and accepting the online check input, I acknowledge that I have read this release of liability, the policies, terms and conditions, and am signing it voluntarily.',
] as const;

export type EventRegistration = {
  guestEnabled: boolean;
  endTime: string;
  participantsNeeded: number;
  opensAt: string;
  closesAt: string;
  addressNotes: string;
  givePulseUrl: string;
  cancelled: boolean;
};
export const DEFAULT_EVENT_REGISTRATION: EventRegistration = {
  guestEnabled: false, endTime: '', participantsNeeded: 20, opensAt: '', closesAt: '',
  addressNotes: '', givePulseUrl: '', cancelled: false,
};

export function eventClockTime(value: unknown): string {
  if (typeof value !== 'string') return '';
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return value;
  const match = value.trim().match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i);
  if (!match || +match[1] < 1 || +match[1] > 12) return '';
  return `${String(+match[1] % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0)).padStart(2, '0')}:${match[2]}`;
}

export function validateEventRegistration(raw: unknown, date: unknown, time: unknown): EventRegistration {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid registration settings.');
  const input = raw as Record<string, unknown>;
  const result: EventRegistration = { ...DEFAULT_EVENT_REGISTRATION };
  for (const key of ['guestEnabled', 'cancelled'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') throw new Error('Invalid registration setting.');
    result[key] = input[key] === true;
  }
  for (const key of ['endTime', 'opensAt', 'closesAt', 'addressNotes', 'givePulseUrl'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'string') throw new Error('Invalid registration field.');
    result[key] = String(input[key] ?? '').trim();
  }
  const capacity = input.participantsNeeded ?? 20;
  if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 1 || capacity > 1000) throw new Error('Participants needed must be between 1 and 1,000.');
  result.participantsNeeded = capacity;
  if (result.addressNotes.length > 1000 || /[<>\u0000-\u0008]/.test(result.addressNotes)) throw new Error('Enter plain-text address notes of up to 1,000 characters.');
  if (result.givePulseUrl) {
    let url: URL;
    try { url = new URL(result.givePulseUrl); } catch { throw new Error('Enter a GivePulse event URL.'); }
    if (url.protocol !== 'https:' || url.hostname !== 'www.givepulse.com' || url.username || url.password || url.port || !/^\/event\/\d+(?:-[^/]+)?\/?$/.test(url.pathname) || url.search || url.hash) throw new Error('Use an https://www.givepulse.com/event/… event link without query parameters.');
  }
  const start = centralEmailTime(`${date}T${eventClockTime(time)}`);
  if (!result.endTime) throw new Error('Choose an end time.');
  const end = centralEmailTime(`${date}T${result.endTime}`);
  if (end <= start) throw new Error('End time must be after start time on the same date.');
  const open = result.opensAt ? centralEmailTime(result.opensAt) : '';
  const close = result.closesAt ? centralEmailTime(result.closesAt) : end;
  if (close > end || (open && (open >= close || open >= end))) throw new Error('Registration must open before it closes, and close by the event end.');
  return result;
}

export function guestRegistrationWindow(event: Record<string, any>, now = new Date()): string | null {
  if (!event.registration?.guestEnabled || event.deleting) return 'Guest registration is not available for this event.';
  if (event.registration.cancelled) return 'This event has been cancelled.';
  try {
    const config = validateEventRegistration(event.registration, event.date, event.time);
    const opens = config.opensAt ? centralEmailTime(config.opensAt) : '';
    const closes = config.closesAt ? centralEmailTime(config.closesAt) : centralEmailTime(`${event.date}T${config.endTime}`);
    const instant = now.toISOString();
    if (opens && instant < opens) return 'Registration has not opened yet.';
    if (instant >= closes) return 'Registration has closed.';
    return null;
  } catch { return 'This event needs valid registration dates before sign-ups can open.'; }
}

export function validateGuestName(value: unknown): string {
  if (typeof value !== 'string' || value.length > 80) throw new Error('Enter a name of up to 80 characters.');
  const name = value.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!name || !/[\p{L}\p{M}]/u.test(name) || !/^[\p{L}\p{M} .’'\-]+$/u.test(name)) throw new Error('Enter a name using letters, spaces, apostrophes, periods, or hyphens.');
  return name;
}

export type GuestParticipant = {
  firstName: string;
  lastName: string;
  email: string;
  platformLiability: boolean;
  apfWaiver: boolean;
  adultMinorRelease: boolean;
};

export function validateGuestParticipant(value: unknown): GuestParticipant {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Enter the participant details.');
  const input = value as Record<string, unknown>;
  const firstName = validateGuestName(input.firstName);
  const lastName = validateGuestName(input.lastName);
  if (typeof input.email !== 'string' || input.email.length > 254) throw new Error('Enter a valid email address.');
  const email = input.email.trim().toLowerCase();
  if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) throw new Error('Enter a valid email address.');
  if (input.platformLiability !== true || input.apfWaiver !== true || input.adultMinorRelease !== true) throw new Error('Agree to all three releases for every participant.');
  return { firstName, lastName, email, platformLiability: true, apfWaiver: true, adultMinorRelease: true };
}

export function validateGuestParty(input: Record<string, unknown>): { participant: GuestParticipant; minors: GuestParticipant[] } {
  const participant = validateGuestParticipant(input);
  const minors = input.minors ?? [];
  if (!Array.isArray(minors) || minors.length > MAX_GUEST_MINORS) throw new Error(`Add no more than ${MAX_GUEST_MINORS} minors per registration.`);
  return { participant, minors: minors.map(validateGuestParticipant) };
}
