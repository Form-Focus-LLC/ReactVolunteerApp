export const EMAIL_TIME_ZONE = 'America/Chicago';

/** Convert an explicit Central wall-clock time, rejecting DST gaps/ambiguity. */
export function centralEmailTime(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Choose a valid Central date and time.');
  const wall = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== value) throw new Error('Invalid calendar date.');
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: EMAIL_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const matches = [5, 6].map(offset => new Date(wall + offset * 3600000)).filter(date => {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` === value;
  });
  if (matches.length !== 1) throw new Error('That Central time is skipped or repeated by daylight saving time. Choose another time.');
  return matches[0].toISOString();
}

export function dayBeforeEventReminder(date: unknown): string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Event needs a valid date.');
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new Error('Invalid event date.');
  parsed.setUTCDate(parsed.getUTCDate() - 1);
  return centralEmailTime(`${parsed.toISOString().slice(0, 10)}T09:00`);
}
