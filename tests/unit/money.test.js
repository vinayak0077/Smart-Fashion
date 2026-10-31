import { describe, it, expect } from 'vitest';
import {
  formatMoney,
  parseMoney,
  add,
  subtract,
  sum,
  multiply,
  discountPercent,
  isMinor,
} from '../../src/core/money.js';

describe('money', () => {
  it('formats whole rupees without decimals and paise with two', () => {
    expect(formatMoney(129900)).toBe('₹1,299');
    expect(formatMoney(129950)).toBe('₹1,299.50');
    expect(formatMoney(0)).toBe('₹0');
    expect(formatMoney(129900, { fractions: 'always' })).toBe('₹1,299.00');
  });
  it('uses Indian digit grouping (lakh / crore)', () => {
    expect(formatMoney(12345678900)).toBe('₹12,34,56,789');
  });
  it('refuses non-integer paise instead of guessing', () => {
    expect(() => formatMoney(10.5)).toThrow(TypeError);
    expect(() => formatMoney('100')).toThrow(TypeError);
    expect(() => formatMoney(NaN)).toThrow(TypeError);
    expect(isMinor(100)).toBe(true);
    expect(isMinor(1.5)).toBe(false);
  });
  it('parses typed amounts into paise', () => {
    expect(parseMoney('₹1,299.50')).toBe(129950);
    expect(parseMoney('1299')).toBe(129900);
    expect(parseMoney('1299.5')).toBe(129950);
    expect(parseMoney('Rs. 10')).toBe(1000);
    expect(parseMoney('0.05')).toBe(5);
  });
  it('rejects invalid typed amounts', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1..2', null, undefined, 12])
      expect(parseMoney(bad)).toBeNull();
  });
  it('does integer arithmetic exactly (no 0.1 + 0.2 problem)', () => {
    expect(add(10, 20)).toBe(30);
    expect(subtract(100, 1)).toBe(99);
    expect(sum([10, 20, 30])).toBe(60);
    expect(multiply(129900, 3)).toBe(389700);
    expect(() => multiply(100, 1.5)).toThrow(TypeError);
    expect(() => multiply(100, -1)).toThrow(TypeError);
  });
  it('computes a display-only discount percent, rounded down', () => {
    expect(discountPercent(200000, 150000)).toBe(25);
    expect(discountPercent(299900, 199900)).toBe(33); // 33.34 -> 33, never overstates
    expect(discountPercent(100000, 100000)).toBe(0);
    expect(discountPercent(100000, 120000)).toBe(0);
  });
});
