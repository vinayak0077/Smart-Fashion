import { describe, it, expect } from 'vitest';
import { formatDate, formatRelative, formatOrderNumber, toDate } from '../../src/core/format.js';

describe('format', () => {
  it('shows dates in Asia/Kolkata (UTC+5:30), not UTC', () => {
    expect(formatDate('2026-03-12T10:00:00Z')).toBe('12 Mar 2026');
    // 19:00 UTC is already 00:30 the NEXT day in India
    expect(formatDate('2026-03-12T19:00:00Z')).toBe('13 Mar 2026');
    expect(formatDate('2026-03-12T11:00:00Z', 'time')).toMatch(/^4:30\s?pm$/i);
    expect(formatDate('2026-03-12T11:00:00Z', 'datetime')).toMatch(/^12 Mar 2026,\s*4:30\s?pm$/i);
  });
  it('returns an empty string for invalid dates', () => {
    expect(formatDate('not a date')).toBe('');
    expect(formatDate(null)).toBe('');
    expect(toDate('')).toBeNull();
  });
  it('formats relative times', () => {
    const now = new Date('2026-03-12T10:00:00Z');
    expect(formatRelative('2026-03-12T09:59:50Z', now)).toBe('just now');
    expect(formatRelative('2026-03-12T09:55:00Z', now)).toBe('5 minutes ago');
    expect(formatRelative('2026-03-12T07:00:00Z', now)).toBe('3 hours ago');
    expect(formatRelative('2026-03-10T10:00:00Z', now)).toBe('2 days ago');
    expect(formatRelative('2026-03-13T10:00:00Z', now)).toBe('tomorrow');
    expect(formatRelative('2026-01-01T10:00:00Z', now)).toBe('1 Jan 2026'); // older than 30 days -> the date
  });
  it('tidies order numbers', () => {
    expect(formatOrderNumber('  sf-1001 ')).toBe('SF-1001');
    expect(formatOrderNumber('x')).toBe('');
    expect(formatOrderNumber('<script>')).toBe('');
    expect(formatOrderNumber(null)).toBe('');
  });
});
