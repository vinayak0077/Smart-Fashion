// @path: src/admin/components/order-timeline.js
/**
 * Order timeline (PLAN_P8-D 015): the history of one order, newest first. Pure drawing, no network.
 * Each entry says what happened, who did it (words, not colour), whether the customer can see it, and the reason if any.
 * Text is set with textContent; nothing from the database is put in as HTML.
 */
import { h } from '../../core/dom.js';
import { orderStatusLabel } from '../lib/order-model.js';

const TYPE_LABELS = {
  status_changed: 'Status changed',
  order_placed: 'Order placed',
  order_created: 'Order placed',
  payment_paid: 'Payment received',
  payment_failed: 'Payment failed',
  tracking_updated: 'Tracking updated',
  internal_note: 'Staff note',
  cancel_requested: 'Cancellation requested',
};
const ACTOR_LABELS = { customer: 'Customer', staff: 'Staff', system: 'System', webhook: 'Payment provider' };

function when(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function titleFor(event) {
  if (event.from_status || event.to_status) {
    if (event.from_status && event.to_status) return `${orderStatusLabel(event.from_status)} \u2192 ${orderStatusLabel(event.to_status)}`;
    return `Status: ${orderStatusLabel(event.to_status || event.from_status)}`;
  }
  if (TYPE_LABELS[event.event_type]) return TYPE_LABELS[event.event_type];
  const text = String(event.event_type || 'Event').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** @returns {{ el: HTMLElement, update: (events: object[]) => void }} */
export function createOrderTimeline(events = []) {
  const list = h('ol', { class: 'a-timeline__list' });
  const el = h('section', { class: 'a-timeline', 'aria-labelledby': 'a-timeline-title' }, [
    h('h2', { class: 'a-orders__heading', id: 'a-timeline-title' }, 'History'),
    list,
  ]);

  function update(next) {
    const items = Array.isArray(next) ? next : [];
    if (items.length === 0) {
      list.replaceChildren(h('li', { class: 'a-timeline__empty' }, 'No history yet.'));
      return;
    }
    list.replaceChildren(
      ...items.map((event) => {
        const meta = event.metadata && typeof event.metadata === 'object' ? event.metadata : {};
        const lines = [];
        if (event.event_type === 'tracking_updated' && (meta.courier_name || meta.tracking_number)) {
          lines.push(h('p', { class: 'a-timeline__text' }, `${meta.courier_name || ''} ${meta.tracking_number || ''}`.trim()));
        }
        if (event.reason) lines.push(h('p', { class: 'a-timeline__text' }, String(event.reason)));
        return h('li', { class: 'a-timeline__item' }, [
          h('p', { class: 'a-timeline__title' }, titleFor(event)),
          h('p', { class: 'a-timeline__meta' }, [
            when(event.created_at),
            ` \u00B7 ${ACTOR_LABELS[event.actor_type] || 'System'}`,
            ` \u00B7 ${event.visibility === 'customer' ? 'Customer can see this' : 'Staff only'}`,
          ].join('')),
          ...lines,
        ]);
      }),
    );
  }
  update(events);
  return { el, update };
}

// END OF FILE
