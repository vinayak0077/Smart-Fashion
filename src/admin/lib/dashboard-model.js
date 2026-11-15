// @path: src/admin/lib/dashboard-model.js
/**
 * dashboard-model.js (PLAN_P7 026, added): pure shaping of what admin_dashboard_summary and admin_dashboard_attention
 * return (migration 20261110000200) into plain objects the dashboard page draws. No DOM, no network.
 * Money is whole paise (minor units), as everywhere else.
 */

export const STATUS_ORDER = ['pending_payment', 'awaiting_confirmation', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'expired'];

export const STATUS_LABELS = Object.freeze({
  pending_payment: 'Waiting for payment',
  awaiting_confirmation: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  processing: 'Processing',
  packed: 'Packed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  expired: 'Expired',
});

/**
 * Where each "needs attention" card links. The filter names (f_queue, f_status, f_refund_status, f_stock) are a promise to
 * the Phase 8 list pages: each page must understand them (see DECISIONS_LOG P7-10).
 */
export const ATTENTION_CARDS = [
  { key: 'new_orders', label: 'New orders', href: '/admin/orders.html?f_queue=new', hint: 'Not opened yet' },
  { key: 'awaiting_confirmation', label: 'Awaiting confirmation', href: '/admin/orders.html?f_queue=awaiting_confirmation', hint: 'Cash on delivery to confirm' },
  { key: 'to_pack', label: 'To pack', href: '/admin/orders.html?f_queue=to_pack', hint: 'Confirmed or processing' },
  { key: 'orders_needing_attention', label: 'Orders with a problem', href: '/admin/orders.html?f_queue=attention', hint: 'Flagged for a person to look at' },
  { key: 'returns_open', label: 'Returns to review', href: '/admin/returns.html?f_status=open', hint: 'Submitted or under review' },
  { key: 'refunds_pending', label: 'Refunds pending', href: '/admin/payments.html?f_refund_status=pending', hint: 'Not sent yet' },
  { key: 'support_open', label: 'Support requests', href: '/admin/requests.html?f_status=open', hint: 'Open or waiting for us' },
  { key: 'reviews_pending', label: 'Reviews to moderate', href: '/admin/reviews.html?f_status=pending', hint: 'Waiting for approval' },
  { key: 'low_stock', label: 'Low stock', href: '/admin/inventory.html?f_stock=low', hint: 'At or below the alert level' },
  { key: 'out_of_stock', label: 'Out of stock', href: '/admin/inventory.html?f_stock=out', hint: 'Nothing left to sell' },
];

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Percent change, or null when there is no earlier number to compare with. */
export function percentChange(current, previous) {
  const prev = num(previous);
  if (prev === 0) return null;
  return ((num(current) - prev) / prev) * 100;
}

/**
 * The little "up 12.5%" note under a number.
 * @param {number} current
 * @param {number} previous
 * @param {{ higherIsBetter?: boolean }} [options] false for cancellations, returns, refunds
 * @returns {{ text: string, direction: 'up'|'down'|'flat', tone: 'good'|'bad'|'neutral' } | null}
 */
export function changeFor(current, previous, { higherIsBetter = true } = {}) {
  const pct = percentChange(current, previous);
  if (pct === null) {
    return num(current) === 0 ? null : { text: 'New: nothing to compare with', direction: 'up', tone: 'neutral' };
  }
  const rounded = Math.round(pct * 10) / 10;
  if (rounded === 0) return { text: 'No change vs previous period', direction: 'flat', tone: 'neutral' };
  const up = rounded > 0;
  return {
    text: `${Math.abs(rounded)}% vs previous period`,
    direction: up ? 'up' : 'down',
    tone: up === higherIsBetter ? 'good' : 'bad',
  };
}

function average(valueMinor, orders) {
  return orders > 0 ? Math.round(valueMinor / orders) : 0;
}

/**
 * @param {object} raw result of admin_dashboard_summary
 * @returns {{ range: object, previousRange: object, includeDemo: boolean, isEmpty: boolean,
 *             metrics: Array<{ key: string, label: string, kind: 'money'|'count', value: number, previous: number, change: object|null }>,
 *             daily: Array<{ day: string, orders: number, valueMinor: number }>,
 *             topProducts: Array<{ productId: string|null, name: string, units: number, valueMinor: number }>,
 *             statusCounts: Array<{ status: string, label: string, count: number }> }}
 */
export function shapeSummary(raw) {
  if (!raw || typeof raw !== 'object' || !raw.current || !raw.previous) throw new TypeError('shapeSummary(): unexpected result');
  const cur = raw.current;
  const prev = raw.previous;
  const curOrders = num(cur.orders);
  const prevOrders = num(prev.orders);
  const curValue = num(cur.order_value_minor);
  const prevValue = num(prev.order_value_minor);

  const defs = [
    ['orders', 'Orders', 'count', curOrders, prevOrders, true],
    ['order_value', 'Order value', 'money', curValue, prevValue, true],
    ['average_order_value', 'Average order value', 'money', average(curValue, curOrders), average(prevValue, prevOrders), true],
    ['units', 'Units sold', 'count', num(cur.units), num(prev.units), true],
    ['customers', 'Customers', 'count', num(cur.customers), num(prev.customers), true],
    ['cancelled', 'Cancelled orders', 'count', num(cur.cancelled), num(prev.cancelled), false],
    ['returns_requested', 'Return requests', 'count', num(cur.returns_requested), num(prev.returns_requested), false],
    ['refunded', 'Refunded', 'money', num(cur.refunded_minor), num(prev.refunded_minor), false],
  ];
  const metrics = defs.map(([key, label, kind, value, previous, higherIsBetter]) => ({
    key,
    label,
    kind,
    value,
    previous,
    change: changeFor(value, previous, { higherIsBetter }),
  }));

  const daily = (Array.isArray(raw.daily) ? raw.daily : []).map((d) => ({ day: String(d.day), orders: num(d.orders), valueMinor: num(d.value_minor) }));
  const counts = raw.status_counts && typeof raw.status_counts === 'object' ? raw.status_counts : {};
  const known = STATUS_ORDER.filter((s) => num(counts[s]) > 0);
  const others = Object.keys(counts).filter((s) => !STATUS_ORDER.includes(s) && num(counts[s]) > 0);

  return {
    range: raw.range,
    previousRange: raw.previous_range,
    includeDemo: raw.include_demo === true,
    isEmpty: curOrders === 0 && daily.every((d) => d.orders === 0) && known.length === 0,
    metrics,
    daily,
    topProducts: (Array.isArray(raw.top_products) ? raw.top_products : []).map((p) => ({
      productId: p.product_id ?? null,
      name: String(p.name ?? ''),
      units: num(p.units),
      valueMinor: num(p.value_minor),
    })),
    statusCounts: [...known, ...others].map((status) => ({ status, label: STATUS_LABELS[status] ?? status, count: num(counts[status]) })),
  };
}

/**
 * Only counts the person may see (the database sends null for the rest) become cards.
 * @param {object} raw result of admin_dashboard_attention
 * @returns {{ cards: Array<{ key: string, label: string, count: number, href: string, hint: string }>, total: number }}
 */
export function shapeAttention(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const cards = ATTENTION_CARDS.filter((card) => source[card.key] !== null && source[card.key] !== undefined).map((card) => ({
    key: card.key,
    label: card.label,
    count: num(source[card.key]),
    href: card.href,
    hint: card.hint,
  }));
  return { cards, total: cards.reduce((sum, card) => sum + card.count, 0) };
}

// END OF FILE
