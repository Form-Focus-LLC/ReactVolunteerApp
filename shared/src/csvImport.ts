import { buildCsv } from './csvSafe';
import { detectMalicious, LIMITS, sanitizeEmail, sanitizePhone, sanitizeText } from './sanitize';

export const CSV_MAX_BYTES = 1024 * 1024;
export const CONTACT_IMPORT_MAX_ROWS = 200;
export type ContactImportTarget = 'mailingList' | 'volunteers';
export type ImportedContact = { email: string; name: string; phone: string };

// Strict RFC-4180-style parsing. Never evaluate cells or interpret them as HTML.
// Bounds apply during parsing, including to malformed/unterminated fields.
export function parseCsv(text: string, maxRows = 2001): string[][] {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > CSV_MAX_BYTES) {
    throw new Error('CSV files must be 1 MB or smaller.');
  }
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, closed = false;
  const cell = () => {
    row.push(field); field = ''; closed = false;
    if (row.length > 50) throw new Error('CSV files may have at most 50 columns.');
  };
  const line = () => {
    cell();
    if (row.some(value => value.trim())) rows.push(row);
    row = [];
    if (rows.length > maxRows) throw new Error(`CSV files may have at most ${maxRows - 1} data rows.`);
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\0') throw new Error('CSV contains invalid binary data. Use UTF-8 CSV.');
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else field += ch;
    } else if (ch === ',') cell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      line();
    } else if (ch === '"' && field === '' && !closed) quoted = true;
    else {
      if (closed || ch === '"') throw new Error(`Malformed quoting near row ${rows.length + 1}.`);
      field += ch;
    }
    if (field.length > 10000) throw new Error('A CSV cell exceeds the 10,000 character limit.');
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  if (field || row.length || closed) line();
  if (!rows.length) throw new Error('The CSV is empty.');
  const width = rows[0].length;
  rows.forEach((values, index) => {
    if (values.length !== width) throw new Error(`Row ${index + 1} has ${values.length} columns; expected ${width}.`);
  });
  return rows;
}

export function sanitizeCsvDocument(text: string): string {
  const [headers, ...rows] = parseCsv(text);
  const csv = buildCsv(headers, rows);
  if (new TextEncoder().encode(csv).length > CSV_MAX_BYTES) throw new Error('Sanitized CSV exceeds 1 MB.');
  return csv;
}

export function parseContactCsv(text: string, target: ContactImportTarget) {
  const [header, ...data] = parseCsv(text, CONTACT_IMPORT_MAX_ROWS + 1);
  const headers = header.map(value => value.trim().toLowerCase().replace(/[ _-]/g, ''));
  if (new Set(headers).size !== headers.length) throw new Error('CSV headers must be unique.');
  const column = (...names: string[]) => {
    const matches = headers.map((value, index) => names.includes(value) ? index : -1).filter(index => index >= 0);
    if (matches.length > 1) throw new Error(`Use only one ${names[0]} column.`);
    return matches[0] ?? -1;
  };
  const emailIndex = column('email', 'emailaddress');
  const nameIndex = column('name', 'fullname');
  const firstIndex = column('firstname');
  const lastIndex = column('lastname');
  const phoneIndex = column('phone', 'phonenumber');
  const statusIndex = column('status', 'subscriptionstatus');
  if (emailIndex < 0) throw new Error('Include an Email column in the CSV header.');
  if (!data.length) throw new Error('Include at least one contact below the header.');
  const contacts: ImportedContact[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  // A suppressed row wins over a subscribed duplicate in the same file,
  // regardless of their order. Never turn a mixed-status export into opt-in.
  const eligibleStatus = (row: string[]) => {
    const status = (row[statusIndex] || '').trim().toLowerCase();
    return !status || ['subscribed', 'active', 'confirmed'].includes(status);
  };
  const suppressedEmails = new Set(target === 'mailingList'
    ? data.filter(row => !eligibleStatus(row)).map(row => row[emailIndex].trim().toLowerCase()) : []);
  let duplicates = 0, excluded = 0;
  data.forEach((row, index) => {
    if (target === 'mailingList' && (!eligibleStatus(row) || suppressedEmails.has(row[emailIndex].trim().toLowerCase()))) {
      excluded++; return;
    }
    const rawEmail = row[emailIndex].trim();
    const email = sanitizeEmail(rawEmail);
    const rawName = nameIndex >= 0 ? row[nameIndex] : [row[firstIndex], row[lastIndex]].filter(Boolean).join(' ');
    const name = sanitizeText(rawName).trim();
    const phone = sanitizePhone(row[phoneIndex] || '');
    if (!email || email.length > LIMITS.email || email !== rawEmail.toLowerCase()
      || /^[=+\-@]/.test(email)) errors.push(`Row ${index + 2}: enter a valid email address.`);
    else if ((target === 'volunteers' && !name) || name.length > LIMITS.name
      || detectMalicious(rawName).blocked) errors.push(`Row ${index + 2}: enter a valid name (up to ${LIMITS.name} characters).`);
    else if (seen.has(email)) duplicates++;
    else { seen.add(email); contacts.push({ email, name, phone }); }
  });
  return { contacts, errors, duplicates, excluded, total: data.length };
}
