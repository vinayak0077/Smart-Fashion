import { describe, it, expect } from 'vitest';
import { validateReview, textCounter, REVIEW_PENDING_MESSAGE } from '../../src/pages/lib/review-form-state.js';

describe('validateReview', () => {
  it('accepts a good review', () => {
    const r = validateReview({ rating: '5', title: ' Great ', text: 'Fits really well and feels good.' });
    expect(r.ok).toBe(true);
    expect(r.clean).toEqual({ rating: 5, title: 'Great', text: 'Fits really well and feels good.' });
  });
  it('needs a rating from 1 to 5', () => {
    for (const rating of [0, 6, 2.5, '', undefined]) expect(validateReview({ rating, text: 'long enough text here' }).errors.rating).toBeTruthy();
  });
  it('limits the title and the text', () => {
    expect(validateReview({ rating: 4, title: 'x'.repeat(101), text: 'long enough text here' }).errors.title).toBeTruthy();
    expect(validateReview({ rating: 4, text: 'short' }).errors.text).toBeTruthy();
    expect(validateReview({ rating: 4, text: 'x'.repeat(2001) }).errors.text).toBeTruthy();
  });
  it('has the moderation message and a counter', () => {
    expect(REVIEW_PENDING_MESSAGE).toBe('Your review is awaiting moderation.');
    expect(textCounter('abc')).toBe('3 / 2000');
  });
});
