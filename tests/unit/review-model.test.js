// @path: tests/unit/review-model.test.js
import { describe, expect, it } from 'vitest';
import {
  allowedMoves,
  canMove,
  canModerateReviews,
  cleanFilter,
  cleanRatingFilter,
  cleanSortField,
  customerReference,
  excerpt,
  moveNeedsReason,
  ratingWords,
  REASON_MAX,
  reviewFlags,
  reviewStateLabel,
  starsText,
  validateNote,
  validateReason,
} from '../../src/admin/lib/review-model.js';

describe('review-model: words and cleaning', () => {
  it('gives plain state words and a safe fallback', () => {
    expect(reviewStateLabel('pending')).toBe('Waiting for review');
    expect(reviewStateLabel('approved')).toBe('Approved (public)');
    expect(reviewStateLabel('nope')).toBe('Unknown');
  });
  it('cleans filters and sort fields', () => {
    expect(cleanFilter('hidden')).toBe('hidden');
    expect(cleanFilter('x; drop table')).toBe('all');
    expect(cleanRatingFilter(3)).toBe('3');
    expect(cleanRatingFilter('9')).toBe('all');
    expect(cleanRatingFilter(undefined)).toBe('all');
    expect(cleanSortField('rating')).toBe('rating');
    expect(cleanSortField('email')).toBe('created_at');
  });
});

describe('review-model: moves', () => {
  it('lists the allowed moves for each state', () => {
    expect(allowedMoves('pending')).toEqual(['approved', 'hidden', 'rejected']);
    expect(allowedMoves('approved')).toEqual(['hidden', 'rejected', 'pending']);
    expect(allowedMoves('rejected')).toEqual(['approved', 'pending']);
    expect(allowedMoves('weird')).toEqual([]);
  });
  it('never allows a move to the same state and returns a copy', () => {
    for (const s of ['pending', 'approved', 'hidden', 'rejected']) expect(canMove(s, s)).toBe(false);
    const list = allowedMoves('pending');
    list.push('x');
    expect(allowedMoves('pending')).toHaveLength(3);
  });
  it('needs a reason only to hide or reject', () => {
    expect(moveNeedsReason('hidden')).toBe(true);
    expect(moveNeedsReason('rejected')).toBe(true);
    expect(moveNeedsReason('approved')).toBe(false);
    expect(moveNeedsReason('pending')).toBe(false);
  });
});

describe('review-model: reason and note', () => {
  it('requires a reason to hide or reject', () => {
    expect(validateReason('', 'rejected').ok).toBe(false);
    expect(validateReason('too', 'hidden').ok).toBe(false);
    expect(validateReason('  Contains   abusive words ', 'rejected')).toEqual({ ok: true, value: 'Contains abusive words', error: null });
  });
  it('accepts an empty reason to approve', () => {
    expect(validateReason('', 'approved')).toEqual({ ok: true, value: '', error: null });
  });
  it('refuses a very long reason', () => {
    expect(validateReason('a'.repeat(REASON_MAX + 1), 'hidden').ok).toBe(false);
  });
  it('checks a note and keeps line breaks', () => {
    expect(validateNote('hi').ok).toBe(false);
    expect(validateNote('Check order\r\nwith the courier').value).toBe('Check order\nwith the courier');
    expect(validateNote('x'.repeat(1001)).ok).toBe(false);
  });
});

describe('review-model: display helpers', () => {
  it('draws stars and says the rating in words', () => {
    expect(starsText(4)).toBe('★★★★☆');
    expect(starsText('5')).toBe('★★★★★');
    expect(starsText(0)).toBe('');
    expect(starsText(2.5)).toBe('');
    expect(ratingWords(1)).toBe('1 out of 5 star');
    expect(ratingWords(3)).toBe('3 out of 5 stars');
    expect(ratingWords(null)).toBe('');
  });
  it('shortens text at a word', () => {
    expect(excerpt('  short   text ')).toBe('short text');
    const long = 'word '.repeat(60);
    const out = excerpt(long, 50);
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(51);
    expect(out).not.toMatch(/wor…$/);
  });
  it('shows name and order, never the email', () => {
    expect(customerReference({ customer_name: 'Asha', order_number: 'SF-100031', email: 'a@b.com' })).toBe('Asha (order SF-100031)');
    expect(customerReference({ customer_name: 'Asha' })).toBe('Asha');
    expect(customerReference({})).toBe('Customer');
  });
  it('raises plain flags', () => {
    expect(reviewFlags({ rating: 1 })).toEqual(['Low rating']);
    expect(reviewFlags({ rating: 5, status: 'pending', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-02T10:00:00Z' })).toEqual(['Edited by the customer']);
    expect(reviewFlags({ rating: 5, status: 'approved', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-02T10:00:00Z' })).toEqual([]);
    expect(reviewFlags({ rating: 2, staff_note: 'check' })).toEqual(['Low rating', 'Has a staff note']);
    expect(reviewFlags(null)).toEqual([]);
  });
  it('checks the permission', () => {
    expect(canModerateReviews(['reviews.moderate'])).toBe(true);
    expect(canModerateReviews(['orders.view'])).toBe(false);
    expect(canModerateReviews(null)).toBe(false);
  });
});
// END OF FILE
