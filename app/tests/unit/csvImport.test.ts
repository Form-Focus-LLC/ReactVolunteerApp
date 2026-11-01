import { describe, expect, it } from 'vitest';
import { parseCsv, parseContactCsv, sanitizeCsvDocument } from '@watershed/shared';

describe('CSV parsing and contact validation', () => {
  it('handles BOM, quoted commas, escaped quotes, multiline fields, and CRLF', () => {
    expect(parseCsv('\uFEFFName,Notes\r\n"Doe, Jo","Line 1\n""quoted"""\r\n'))
      .toEqual([['Name', 'Notes'], ['Doe, Jo', 'Line 1\n"quoted"']]);
  });
  it.each(['Email,Name\na@test.org', 'Email\n"not closed', 'Email\n"x"oops', 'Email\nbi"nary', 'Email\n\0'])('rejects malformed CSV: %s', csv => {
    expect(() => parseCsv(csv)).toThrow();
  });
  it('bounds input, columns, field size, and rows', () => {
    expect(() => parseCsv('x'.repeat(1024 * 1024 + 1))).toThrow(/1 MB/);
    expect(() => parseCsv(Array(51).fill('x').join(','))).toThrow(/50 columns/);
    expect(() => parseCsv('x'.repeat(10001))).toThrow(/10,000/);
    expect(() => parseContactCsv('Email\n' + Array(201).fill('a@test.org').join('\n'), 'mailingList')).toThrow(/200 data rows/);
  });
  it('normalizes addresses, deduplicates, excludes non-subscribers, and supports name columns', () => {
    const result = parseContactCsv('Email,First Name,Last Name,Status\nA@test.org,Ana,Smith,subscribed\na@test.org,Ana,Smith,active\nx@test.org,X,Y,unsubscribed', 'mailingList');
    expect(result).toMatchObject({ contacts: [{ email: 'a@test.org', name: 'Ana Smith', phone: '' }], duplicates: 1, excluded: 1, errors: [] });
  });
  it('rejects ambiguous headers and invalid contacts instead of silently partially importing', () => {
    expect(() => parseContactCsv('Email,email\na@test.org,b@test.org', 'mailingList')).toThrow(/unique/);
    expect(() => parseContactCsv('Email,Email address\na@test.org,b@test.org', 'mailingList')).toThrow(/only one/);
    expect(parseContactCsv('Email,Name\nnot-an-email,A\na@test.org,', 'volunteers').errors).toHaveLength(2);
  });
  it('lets a suppression override subscribed duplicates anywhere in the file', () => {
    for (const rows of [
      'A@test.org,subscribed\na@test.org,unsubscribed',
      'a@test.org,unsubscribed\nA@test.org,subscribed',
    ]) {
      expect(parseContactCsv(`Email,Status\n${rows}`, 'mailingList')).toMatchObject({ contacts: [], excluded: 2, errors: [] });
    }
  });
  it('neutralizes spreadsheet formulas including leading whitespace and stays idempotent', () => {
    const safe = sanitizeCsvDocument('Name,Formula\nJo,  =1+2\nSam,@SUM(1)');
    expect(parseCsv(safe)[1][1]).toBe("'  =1+2");
    expect(parseCsv(safe)[2][1]).toBe("'@SUM(1)");
    expect(sanitizeCsvDocument(safe)).toBe(safe);
  });
});
