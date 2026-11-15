// @path: src/pages/account/returns.js
/**
 * account/returns.js (PLAN_P6 032): the customer's own return requests, newest first, with their status.
 * Section module loaded by src/pages/account.js for /account/returns. Exports render({ shell, session, params }).
 *  - Reads returnService.listMyRequests() (RLS: own requests only). Each row links to its order (/account/orders/<id>),
 *    where a new request can be started.
 *  - Status words come from core/status-labels.js (returnStatusLabel / returnStatusTone), never typed here.
 *  - No message history: the project has no customer-readable return messages yet (DECISIONS_LOG P6-15).
 *  - Uses the c-account__* list and badge classes styled in item 035 (the same as the order list).
 */
import { h } from '../../core/dom.js';
import { formatDate } from '../../core/format.js';
import { returnStatusLabel, returnStatusTone } from '../../core/status-labels.js';
import { returnService } from '../../services/return-service.js';

const TYPE_LABELS = Object.freeze({ return: 'Return request', refund: 'Refund request', cancellation: 'Cancellation request' });

function humanize(value) {
  const text = String(value || '').replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function itemCount(request) {
  const items = Array.isArray(request.items) ? request.items : [];
  const total = items.reduce((sum, i) => sum + (Number.isInteger(i?.quantity) ? i.quantity : 1), 0);
  return total > 0 ? `${total} ${total === 1 ? 'item' : 'items'}` : '';
}

function requestRow(request) {
  const tone = returnStatusTone(request.status);
  const count = itemCount(request);
  return h('li', { class: 'c-account__order-card' }, [
    h('div', { class: 'c-account__order-main' }, [
      request.order_id
        ? h('a', { class: 'c-account__order-link', href: `/account/orders/${encodeURIComponent(request.order_id)}` }, TYPE_LABELS[request.type] || 'Request')
        : h('span', { class: 'c-account__order-link' }, TYPE_LABELS[request.type] || 'Request'),
      h('p', { class: 'c-account__order-meta' }, [formatDate(request.created_at, 'date'), count ? ` · ${count}` : '']),
      request.reason ? h('p', { class: 'c-account__order-meta' }, `Reason: ${humanize(request.reason)}`) : null,
    ]),
    h('div', { class: 'c-account__order-status' }, [h('span', { class: `c-account__badge c-account__badge--${tone}` }, returnStatusLabel(request.status))]),
  ]);
}

/** @param {{ shell: object }} ctx */
export async function render({ shell }) {
  shell.setTitle('Returns');
  shell.setLoading('Loading your return requests');
  let requests;
  try {
    requests = await returnService.listMyRequests();
  } catch (error) {
    shell.showError(error, { onRetry: () => render({ shell }) });
    return;
  }
  const list = Array.isArray(requests) ? requests : [];
  if (list.length === 0) {
    shell.show(
      h('p', { class: 'c-account__empty' }, [
        'You have not made a return request yet. To start one, open a delivered order. ',
        h('a', { href: '/account/orders' }, 'Go to your orders'),
      ]),
    );
    shell.focusHeading();
    return;
  }
  shell.show(
    h('p', { class: 'c-account__summary' }, `${list.length} ${list.length === 1 ? 'request' : 'requests'}`),
    h('ul', { class: 'c-account__order-cards' }, list.map(requestRow)),
    h('p', {}, ['Need help with a request? ', h('a', { href: '/account/support' }, 'Contact support')]),
  );
  shell.focusHeading();
}

// END OF FILE
