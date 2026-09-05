import { describe, it, expect } from 'vitest';
import { sanitizeCsvCell, generateMailingListCsv } from '../../src/utils/sanitize';

describe('CSV Formula Injection Defense', () => {
  it('neutralizes cells starting with =', () => {
    const dangerous = '=cmd|\x27 /C calc\x27!A0';
    const sanitized = sanitizeCsvCell(dangerous);
    expect(sanitized).toMatch(/^"'/);
    expect(sanitized).toContain("=cmd|");
  });

  it('neutralizes cells starting with +', () => {
    const dangerous = '+1+2';
    const sanitized = sanitizeCsvCell(dangerous);
    expect(sanitized).toBe("\"'+1+2\"");
  });

  it('neutralizes cells starting with -', () => {
    const dangerous = '-2+3+cmd|...';
    const sanitized = sanitizeCsvCell(dangerous);
    expect(sanitized.startsWith("\"'-")).toBe(true);
  });

  it('neutralizes cells starting with @', () => {
    const dangerous = '@SUM(1+1)';
    const sanitized = sanitizeCsvCell(dangerous);
    expect(sanitized).toBe("\"'@SUM(1+1)\"");
  });

  it('neutralizes cells starting with tab or carriage return', () => {
    const tabPayload = '\t=2+2';
    const crPayload = '\r=cmd|...';
    expect(sanitizeCsvCell(tabPayload)).toBe("\"'\t=2+2\"");
    expect(sanitizeCsvCell(crPayload)).toBe("\"'\r=cmd|...\"");
  });

  it('does not prepend single quote to normal email addresses having @ in the middle', () => {
    const normalEmail = 'volunteer@example.com';
    const sanitized = sanitizeCsvCell(normalEmail);
    expect(sanitized).toBe('volunteer@example.com');
  });

  it('neutralizes malicious email payload starting with formula operator', () => {
    const maliciousEmail = '=HYPERLINK("http://attacker.com","click")@example.com';
    const sanitized = sanitizeCsvCell(maliciousEmail);
    expect(sanitized.startsWith("\"'=")).toBe(true);
  });

  it('escapes embedded double quotes by doubling them', () => {
    const textWithQuotes = 'Say "Hello"';
    const sanitized = sanitizeCsvCell(textWithQuotes);
    expect(sanitized).toBe('"Say ""Hello"""');
  });

  it('wraps fields containing commas in quotes', () => {
    const commaText = 'City, State';
    const sanitized = sanitizeCsvCell(commaText);
    expect(sanitized).toBe('"City, State"');
  });
});

describe('generateMailingListCsv', () => {
  it('generates well-formed CSV with headers and sanitized values', () => {
    const subscribers = [
      { email: 'safe@example.com', addedAt: '2026-05-10T12:00:00Z', status: 'Subscribed' },
      { email: '=cmd|attack@danger.com', addedAt: '2026-05-11T12:00:00Z', status: 'Active' },
    ];

    const csv = generateMailingListCsv(subscribers);
    const lines = csv.split('\r\n');

    expect(lines[0]).toBe('Email,Subscription Date,Subscription Status');
    expect(lines[1]).toBe('safe@example.com,2026-05-10,Subscribed');
    expect(lines[2]).toContain("\"'=cmd|attack@danger.com\"");
  });

  it('handles empty subscriber list gracefully', () => {
    const csv = generateMailingListCsv([]);
    expect(csv).toBe('Email,Subscription Date,Subscription Status');
  });
});
