// @path: tests/unit/dashboard-model.test.js
import { describe, expect, it } from 'vitest';
import { changeFor, percentChange, shapeAttention, shapeSummary } from '../../src/admin/lib/dashboard-model.js';

const empty = { orders: 0, order_value_minor: 0, units: 0, customers: 0, cancelled: 0, returns_requested: 0, refunded_minor: 0 };

describe('percentChange and changeFor', () => {
  it('is null when there is nothing earlier', () => {
    expect(percentChange(5, 0)).toBeNull();
  });
  it('shows no note when both periods are empty', () => {
    expect(changeFor(0, 0)).toBeNull();
  });
  it('says new when only the current period has data', () => {
    expect(changeFor(3, 0).direction).toBe('up');
  });
  it('rounds to one decimal and marks tone', () => {
    expect(changeFor(125, 100)).toEqual({ text: '25% vs previous period', direction: 'up', tone: 'good' });
    expect(changeFor(75, 100).tone).toBe('bad');
  });
  it('flips the tone when higher is worse', () => {
    expect(changeFor(2, 1, { higherIsBetter: false }).tone).toBe('bad');
    expect(changeFor(1, 2, { higherIsBetter: false }).tone).toBe('good');
  });
  it('reports flat', () => {
    expect(changeFor(100, 100).direction).toBe('flat');
  });
});

describe('shapeSummary', () => {
  it('handles an empty database', () => {
    const out = shapeSummary({ range: { from: '2026-11-10', to: '2026-11-10' }, previous_range: {}, current: empty, previous: empty, daily: [{ day: '2026-11-10', orders: 0, value_minor: 0 }], top_products: [], status_counts: {} });
    expect(out.isEmpty).toBe(true);
    expect(out.metrics).toHaveLength(8);
    expect(out.metrics[2].value).toBe(0);
    expect(out.statusCounts).toEqual([]);
  });
  it('computes the average order value and keeps status order', () => {
    const out = shapeSummary({
      current: { ...empty, orders: 2, order_value_minor: 30001, units: 3 },
      previous: { ...empty, orders: 1, order_value_minor: 10000 },
      daily: [{ day: '2026-11-10', orders: 2, value_minor: 30001 }],
      top_products: [{ product_id: null, name: 'Shirt', units: 3, value_minor: 30001 }],
      status_counts: { delivered: 1, confirmed: 1, cancelled: 0 },
    });
    expect(out.isEmpty).toBe(false);
    expect(out.metrics[2].value).toBe(15001);
    expect(out.statusCounts.map((s) => s.status)).toEqual(['confirmed', 'delivered']);
    expect(out.topProducts[0].name).toBe('Shirt');
  });
  it('refuses an unexpected result', () => {
    let failed = false;
    try {
      shapeSummary(null);
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  });
});

describe('shapeAttention', () => {
  it('drops counts the person may not see', () => {
    const out = shapeAttention({ new_orders: 2, to_pack: 0, returns_open: null, support_open: 4 });
    expect(out.cards.map((c) => c.key)).toEqual(['new_orders', 'to_pack', 'support_open']);
    expect(out.total).toBe(6);
  });
  it('copes with nothing', () => {
    expect(shapeAttention(null)).toEqual({ cards: [], total: 0 });
  });
});

// END OF FILE
