import { describe, it, expect } from 'vitest';
import { createReturnFlow, setQuantity, setReason, setComment, setPhotos, validateStep, goNext, goBack, buildSubmission } from '../../src/pages/lib/return-flow-state.js';

const LINES = [
  { id: 'a', product_name: 'Jeans', quantity: 2, returned_quantity: 0 },
  { id: 'b', product_name: 'Shirt', quantity: 1, returned_quantity: 1 },
  { id: 'c', product_name: 'Belt', quantity: 1, eligible: false },
];
const REASONS = [{ key: 'size', label: 'Wrong size' }];

describe('createReturnFlow', () => {
  it('keeps only lines that can still be returned', () => {
    const s = createReturnFlow(LINES, { reasons: REASONS });
    expect(s.items.map((i) => i.id)).toEqual(['a']);
    expect(s.items[0].max).toBe(2);
    expect(s.step).toBe('items');
  });
});

describe('setQuantity', () => {
  it('clamps to the allowed range and removes zero', () => {
    let s = createReturnFlow(LINES);
    s = setQuantity(s, 'a', 5);
    expect(s.quantities.a).toBe(2);
    s = setQuantity(s, 'a', 0);
    expect(s.quantities).toEqual({});
    expect(setQuantity(s, 'zzz', 1)).toBe(s);
  });
});

describe('steps', () => {
  it('will not move on without an item', () => {
    const r = goNext(createReturnFlow(LINES));
    expect(r.state.step).toBe('items');
    expect(r.errors.items).toBeTruthy();
  });
  it('moves through the steps and back', () => {
    let s = setQuantity(createReturnFlow(LINES, { reasons: REASONS }), 'a', 1);
    s = goNext(s).state;
    expect(s.step).toBe('reason');
    expect(goNext(s).errors.reason).toBeTruthy();
    s = goNext(setReason(s, 'size')).state;
    expect(s.step).toBe('photos');
    s = goNext(s).state;
    expect(s.step).toBe('review');
    expect(goBack(s).step).toBe('photos');
  });
  it('rejects a reason not in the list', () => {
    const s = setReason(createReturnFlow(LINES, { reasons: REASONS }), 'other');
    expect(validateStep(s, 'reason').errors.reason).toBeTruthy();
  });
  it('checks photos', () => {
    const s = createReturnFlow(LINES);
    expect(validateStep(setPhotos(s, [{ type: 'image/gif', size: 10 }]), 'photos').ok).toBe(false);
    expect(validateStep(setPhotos(s, [{ type: 'image/png', size: 6 * 1024 * 1024 }]), 'photos').ok).toBe(false);
    expect(validateStep(setPhotos(s, [{ type: 'image/png', size: 100 }]), 'photos').ok).toBe(true);
    const four = [1, 2, 3, 4].map(() => ({ type: 'image/png', size: 100 }));
    expect(validateStep(setPhotos(s, four), 'photos').ok).toBe(false);
  });
  it('limits the comment', () => {
    expect(validateStep(setComment(createReturnFlow(LINES), 'x'.repeat(1001)), 'reason').errors.comment).toBeTruthy();
  });
});

describe('buildSubmission', () => {
  it('is null until everything is valid, then lists the items', () => {
    let s = createReturnFlow(LINES, { reasons: REASONS });
    expect(buildSubmission(s)).toBeNull();
    s = setComment(setReason(setQuantity(s, 'a', 2), 'size'), '  too small ');
    expect(buildSubmission(s)).toEqual({ items: [{ order_item_id: 'a', quantity: 2 }], reason: 'size', comment: 'too small', photo_count: 0 });
  });
});
