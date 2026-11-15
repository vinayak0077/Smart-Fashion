// @path: src/pages/account/order.js
/**
 * account/order.js (PLAN_P6 028): one order of the signed-in customer: items, address, payment, progress, tracking, actions.
 * Loaded by src/pages/account.js for /account/orders/<id>. Exports render({ shell, session, params }).
 *  - Reading and printing come from components/order-details.js (every amount is the server's; nothing is added up here).
 *  - Actions shown by pages/lib/order-actions.js (display only; the server decides again in cancel-order / submit-return).
 *  - Cancel (before packed) and "request cancellation" (packed) call orderService.cancelOrder with a reason of 3 to 500 characters.
 *  - Return: opens the 4-step flow of components/return-flow.js (item 029) when that file exists; otherwise says so plainly.
 *  - Invoice (040): when the order has an invoice number (set by the server at shipping), "View invoice" swaps the details for
 *    components/invoice-print.js, which prints on its own. Review links from an order are not added yet (the review form opens from the product page, 039).
 */
import { h } from '../../core/dom.js';
import { announce } from '../../core/a11y.js';
import { formatMoney } from '../../core/money.js';
import { toast } from '../../components/toast.js';
import { createOrderDetails } from '../../components/order-details.js';
import { createInvoice } from '../../components/invoice-print.js';
import { getOrderActions } from '../lib/order-actions.js';
import { formatOrderDate } from '../lib/order-view.js';
import { orderService } from '../../services/order-service.js';
import '../../styles/pages/account-order.css';

// Optional modules: a missing file shows a plain notice instead of breaking the build (same idea as account.js).
const returnFlowLoaders = import.meta.glob('../../components/return-flow.js');

const REASON_MIN = 3;
const REASON_MAX = 500;

function orderIdFrom(params) {
  const p = params ?? {};
  return p.id ?? p.orderId ?? p.order_id ?? Object.values(p)[0] ?? '';
}

function cancelPanel({ order, requestOnly, onDone }) {
  const label = requestOnly ? 'Request cancellation' : 'Cancel order';
  const hint = requestOnly
    ? 'Your order is already packed. We will pass your request to our team. It is not cancelled until they confirm.'
    : 'Your order has not been packed yet, so it will be cancelled right away.';
  const box = h('div', { class: 'c-account-order__panel' });
  const openButton = h('button', { type: 'button', class: 'c-button c-button--secondary' }, label);

  function showForm() {
    const reason = h('textarea', { class: 'c-account-order__textarea', rows: 3, maxlength: REASON_MAX, required: true });
    const error = h('p', { class: 'c-account-order__error', role: 'alert' });
    const send = h('button', { type: 'submit', class: 'c-button c-button--primary' }, requestOnly ? 'Send request' : 'Cancel this order');
    const keep = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Keep my order');
    const form = h('form', { class: 'c-account-order__form', novalidate: true }, [
      h('p', {}, hint),
      h('label', { class: 'c-account-order__field' }, [h('span', {}, `Why are you cancelling? (${REASON_MIN} to ${REASON_MAX} characters)`), reason]),
      error,
      h('div', { class: 'c-account-order__buttons' }, [send, keep]),
    ]);
    keep.addEventListener('click', () => box.replaceChildren(openButton));
    let busy = false;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const text = reason.value.trim();
      if (text.length < REASON_MIN || text.length > REASON_MAX) {
        error.textContent = `Please tell us why, in ${REASON_MIN} to ${REASON_MAX} characters.`;
        reason.focus();
        return;
      }
      error.textContent = '';
      busy = true;
      send.disabled = true;
      try {
        const result = await orderService.cancelOrder(order.id, text);
        const message = result?.requested
          ? 'We received your cancellation request. Our team will review it and email you.'
          : 'Your order has been cancelled.';
        announce(message);
        onDone(message);
      } catch (e) {
        busy = false;
        send.disabled = false;
        error.textContent = e?.message || 'We could not cancel this order. Please try again.';
        toast.fromError(e);
      }
    });
    box.replaceChildren(form);
    reason.focus();
  }

  openButton.addEventListener('click', showForm);
  box.replaceChildren(openButton);
  return box;
}

function returnPanel({ order, onDone }) {
  const box = h('div', { class: 'c-account-order__panel' });
  const loader = returnFlowLoaders['../../components/return-flow.js'];
  if (!loader) {
    box.replaceChildren(h('p', {}, 'Return requests cannot be started from this page yet.'));
    return box;
  }
  const button = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Request a return');
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const mod = await loader();
      const flow = mod.createReturnFlow({ order, formatMoney, onDone });
      box.replaceChildren(flow.el);
    } catch (e) {
      button.disabled = false;
      toast.fromError(e);
    }
  });
  box.replaceChildren(button);
  return box;
}

/** @param {{ shell: object, params?: object }} ctx */
export async function render({ shell, params }, flash = '') {
  const id = orderIdFrom(params);
  shell.setTitle('Order');
  shell.setLoading('Loading your order');

  let order;
  try {
    order = await orderService.getMyOrder(id);
  } catch (error) {
    if (error?.code === 'NOT_FOUND') {
      shell.show(h('p', { class: 'c-account__empty' }, ['We could not find this order in your account. ', h('a', { href: '/account/orders' }, 'Back to your orders')]));
      return;
    }
    shell.showError(error, { onRetry: () => render({ shell, params }) });
    return;
  }

  const again = (message) => render({ shell, params }, message);
  // Return window days: the setting is not read here (assumed default 7, P6-12). The server decides again.
  const actions = getOrderActions({ status: order.order_status, delivered_at: order.delivered_at });

  const details = createOrderDetails({ formatMoney });
  details.update(order);

  const panels = [];
  if (actions.cancel) panels.push(cancelPanel({ order, requestOnly: false, onDone: again }));
  if (actions.requestCancellation) panels.push(cancelPanel({ order, requestOnly: true, onDone: again }));
  if (actions.requestReturn) {
    panels.push(h('p', {}, `You can request a return until ${formatOrderDate(actions.returnDeadline)}.`));
    panels.push(returnPanel({ order, onDone: again }));
  }
  if (actions.returnWindowClosed) {
    panels.push(h('p', {}, `The return window for this order closed on ${formatOrderDate(actions.returnDeadline)}. Contact support if you need help.`));
  }

  const hasInvoice = typeof order.invoice_number === 'string' && order.invoice_number.trim() !== '';

  function showOrder() {
    shell.setTitle(`Order ${order.order_number}`);
    const invoiceButton = hasInvoice
      ? h('p', {}, [h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: showInvoice }, 'View invoice')])
      : null;
    shell.show(
      h('p', {}, [h('a', { href: '/account/orders' }, 'Back to your orders')]),
      flash ? h('p', { class: 'c-account-order__flash', role: 'status' }, flash) : null,
      details.el,
      invoiceButton,
      panels.length ? h('section', { class: 'c-account-order__actions', 'aria-label': 'Order actions' }, panels) : null,
    );
    shell.focusHeading();
  }

  function showInvoice() {
    shell.setTitle(`Invoice ${order.invoice_number}`);
    shell.show(createInvoice({ order, formatMoney, onBack: showOrder }).el);
    shell.focusHeading();
  }

  showOrder();
}

// END OF FILE
