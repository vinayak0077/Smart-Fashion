// @path: tests/unit/inventory-model.test.js
import { describe, expect, it } from 'vitest';
import { availableOf, reasonLabel, stockStatus, summarize, validateAdjustment, validateThreshold } from '../../src/admin/lib/inventory-model.js';

describe('availableOf and stockStatus', () => {
  it('available is on hand minus reserved and never below 0', () => {
    expect(availableOf({ on_hand: 10, reserved: 3 })).toBe(7);
    expect(availableOf({ on_hand: 2, reserved: 5 })).toBe(0);
    expect(availableOf({})).toBe(0);
  });
  it('out, low and ok', () => {
    expect(stockStatus({ on_hand: 3, reserved: 3, low_stock_threshold: 5 })).toBe('out');
    expect(stockStatus({ on_hand: 5, reserved: 0, low_stock_threshold: 5 })).toBe('low');
    expect(stockStatus({ on_hand: 6, reserved: 0, low_stock_threshold: 5 })).toBe('ok');
  });
  it('a threshold of 0 never warns', () => {
    expect(stockStatus({ on_hand: 1, reserved: 0, low_stock_threshold: 0 })).toBe('ok');
  });
  it('summarize counts each state', () => {
    const rows = [{ on_hand: 0 }, { on_hand: 2, low_stock_threshold: 5 }, { on_hand: 50, low_stock_threshold: 5 }];
    expect(summarize(rows)).toEqual({ total: 3, out: 1, low: 1, ok: 1 });
  });
});

describe('validateAdjustment', () => {
  const row = { on_hand: 10, reserved: 4 };
  it('adds stock', () => {
    const r = validateAdjustment({ mode: 'add', quantity: '5', reason: 'restock' }, row);
    expect(r.ok).toBe(true);
    expect(r.value.delta).toBe(5);
    expect(r.value.new_on_hand).toBe(15);
    expect(r.value.note).toBeNull();
  });
  it('removes stock but never below reserved', () => {
    expect(validateAdjustment({ mode: 'remove', quantity: '6', reason: 'damaged' }, row).ok).toBe(true);
    const bad = validateAdjustment({ mode: 'remove', quantity: '7', reason: 'damaged' }, row);
    expect(bad.ok).toBe(false);
    expect(bad.errors.quantity).toContain('4 are held');
  });
  it('set uses the counted number and may be 0 when nothing is reserved', () => {
    const r = validateAdjustment({ mode: 'set', quantity: '0', reason: 'correction' }, { on_hand: 3, reserved: 0 });
    expect(r.ok).toBe(true);
    expect(r.value.delta).toBe(-3);
    expect(validateAdjustment({ mode: 'set', quantity: '3', reason: 'correction' }, { on_hand: 3, reserved: 0 }).errors.quantity).toBe('This does not change the stock.');
  });
  it('needs a quantity, whole and positive for add and remove', () => {
    expect(validateAdjustment({ mode: 'add', quantity: '', reason: 'restock' }, row).errors.quantity).toBe('Enter how many.');
    expect(validateAdjustment({ mode: 'add', quantity: '2.5', reason: 'restock' }, row).ok).toBe(false);
    expect(validateAdjustment({ mode: 'add', quantity: '-1', reason: 'restock' }, row).ok).toBe(false);
    expect(validateAdjustment({ mode: 'add', quantity: '0', reason: 'restock' }, row).errors.quantity).toBe('Enter 1 or more.');
  });
  it('caps the stock at the maximum', () => {
    expect(validateAdjustment({ mode: 'add', quantity: '1000000', reason: 'restock' }, row).ok).toBe(false);
  });
  it('needs a reason that fits the kind of change', () => {
    expect(validateAdjustment({ mode: 'add', quantity: '1', reason: '' }, row).errors.reason).toBe('Choose a reason.');
    expect(validateAdjustment({ mode: 'add', quantity: '1', reason: 'damaged' }, row).errors.reason).toBe('Choose a reason from the list.');
    expect(validateAdjustment({ mode: 'remove', quantity: '1', reason: 'restock' }, row).ok).toBe(false);
  });
  it('the reason "other" needs a note; notes are limited', () => {
    expect(validateAdjustment({ mode: 'add', quantity: '1', reason: 'other' }, row).errors.note).toBe('Write a short note for this reason.');
    expect(validateAdjustment({ mode: 'add', quantity: '1', reason: 'other', note: 'Gift stock' }, row).ok).toBe(true);
    expect(validateAdjustment({ mode: 'add', quantity: '1', reason: 'restock', note: 'x'.repeat(301) }, row).ok).toBe(false);
  });
  it('an unknown mode is refused', () => {
    expect(validateAdjustment({ mode: 'steal', quantity: '1', reason: 'lost' }, row).errors.mode).toBe('Choose what you want to do.');
  });
});

describe('validateThreshold and reasonLabel', () => {
  it('accepts 0 to 10000 whole numbers', () => {
    expect(validateThreshold('0')).toEqual({ ok: true, value: 0 });
    expect(validateThreshold(' 12 ')).toEqual({ ok: true, value: 12 });
    expect(validateThreshold('').ok).toBe(false);
    expect(validateThreshold('1.5').ok).toBe(false);
    expect(validateThreshold('10001').ok).toBe(false);
    expect(validateThreshold('-1').ok).toBe(false);
  });
  it('labels known and unknown reasons', () => {
    expect(reasonLabel('sale')).toBe('Sale');
    expect(reasonLabel('restock')).toBe('Stock received');
    expect(reasonLabel('return_restock')).toBe('Return restock');
    expect(reasonLabel('')).toBe('Unknown');
  });
});

// END OF FILE
