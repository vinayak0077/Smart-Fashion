/**
 * Order confirmation page entry (PLAN_P5 019): /order-confirmation/:orderNumber
 *  - Signed-in owner: the order is read through the account. Guest: the access token from "?token=" is moved into session
 *    storage and removed from the address bar at once (takeOrderToken); the server checks it (get-order-by-token, files 026/027).
 *  - A pending online payment shows "we are confirming" and checks again on a schedule (order-view nextPollDelay), then stops.
 *    This page NEVER says "paid" on its own: only the order the server returns decides (confirmationView).
 *  - A failed or unfinished online payment offers "Pay now" on the SAME order (start-payment); the cart is not touched here.
 */
import { initPage } from '../core/bootstrap.js';
import { announce } from '../core/a11y.js';
import { h } from '../core/dom.js';
import { isAbortError, userMessage } from '../core/errors.js';
import { formatMoney } from '../core/money.js';
import { buildPath, getPathParam } from '../core/router.js';
import { createOrderDetails } from '../components/order-details.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { getRepos } from '../repositories/registry.js';
import { checkoutService } from '../services/checkout-service.js';
import { takeOrderToken } from './lib/guest-order-access.js';
import { canPayAgain, confirmationView, nextPollDelay } from './lib/order-view.js';
import '../styles/pages/order-confirmation.css';

async function start() {
  const state = await initPage();
  if (!state) return;
  const root = document.getElementById('confirmation-root');
  if (!root) return;

  const orderNumber = String(getPathParam('orderNumber') ?? '').trim();
  const token = takeOrderToken(orderNumber); // also removes "?token=" from the address bar
  const signedIn = Boolean(state.session);

  let order = null;
  let controller = null;
  let pollTimer = null;
  let attempt = 0;
  let paying = false;
  let details = null;
  let headline = null;
  let actions = null;
  let note = null;

  function notFound() {
    root.replaceChildren(
      emptyState({
        title: 'We could not find this order',
        message: 'The link may be incomplete, or the order belongs to another account. You can look it up with your order number and email.',
        action: { label: 'Look up my order', href: buildPath('track-order') },
      }),
    );
  }

  function stopPolling() {
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = null;
  }

  function buildActions(view) {
    const items = [];
    if (canPayAgain(order) && view.kind !== 'cancelled' && view.kind !== 'expired') {
      items.push(
        h('button', { type: 'button', class: 'c-button c-button--primary', disabled: paying || undefined, onClick: payAgain }, paying ? 'Opening payment...' : 'Pay now'),
      );
    }
    items.push(h('a', { class: 'c-button c-button--secondary', href: buildPath('shop') }, 'Continue shopping'));
    items.push(h('a', { class: 'c-button c-button--secondary', href: signedIn ? buildPath('account-orders') : buildPath('track-order') }, signedIn ? 'My orders' : 'Look up another order'));
    return items;
  }

  function draw() {
    const view = confirmationView(order);
    if (!details) {
      details = createOrderDetails({ formatMoney });
      headline = h('section', { class: 'l-order-confirmation__headline', role: 'status' });
      note = h('p', { class: 'l-order-confirmation__note' });
      actions = h('div', { class: 'l-order-confirmation__actions' });
      root.replaceChildren(headline, actions, note, h('div', { class: 'l-order-confirmation__details' }, [details.el]));
    }
    headline.dataset.tone = view.tone;
    headline.replaceChildren(h('h1', { class: 'l-order-confirmation__title' }, view.title), h('p', { class: 'l-order-confirmation__message' }, view.message));
    actions.replaceChildren(...buildActions(view));
    note.textContent = signedIn ? '' : `Keep your order number (${order.order_number}). To look this order up later, use Track order with the email you used at checkout.`;
    note.hidden = signedIn;
    details.update(order);
    document.title = `${view.title} - Smart Fashion`;
    announce(view.title);
  }

  async function load({ first = false } = {}) {
    if (controller) controller.abort();
    controller = new AbortController();
    try {
      order = await checkoutService.getOrderForConfirmation(orderNumber, token, { signal: controller.signal });
      draw();
      schedule(first);
    } catch (error) {
      if (isAbortError(error)) return;
      if (order) {
        // A failed re-check must not wipe a page that is already showing the order.
        schedule(false);
        return;
      }
      if (error?.code === 'NOT_FOUND' || error?.code === 'AUTH_REQUIRED') {
        notFound();
        return;
      }
      root.replaceChildren(errorState({ error, title: 'We could not load your order', onRetry: () => load({ first: true }) }));
    }
  }

  /** While the payment is being confirmed, check again after a growing wait, then stop. */
  function schedule(first) {
    stopPolling();
    if (!order || !confirmationView(order).shouldPoll) {
      attempt = 0;
      return;
    }
    if (first) attempt = 0;
    const delay = nextPollDelay(attempt);
    if (delay === null) {
      note.hidden = false;
      note.textContent = 'We are still waiting for your bank. You do not need to pay again. We will email you as soon as it is confirmed, and you can look this order up later.';
      return;
    }
    attempt += 1;
    pollTimer = setTimeout(() => load(), delay);
  }

  async function payAgain() {
    if (paying || !order) return;
    paying = true;
    draw();
    try {
      const payment = await checkoutService.startPayment(order.id, token);
      const result = await checkoutService.openPaymentWindow(payment, {});
      // Asked directly (not through checkoutService.confirmPayment) so a Buy Now order never empties the cart.
      const answer = await getRepos().payment.verifyPayment(order.id, result, token);
      if (answer?.status === 'paid') toast.success('Payment received.');
      else toast.info('We are confirming your payment. Please keep this page open.');
    } catch (error) {
      if (error?.details?.dismissed) toast.info('The payment was not completed. You can try again.');
      else toast.error(userMessage(error));
    } finally {
      paying = false;
    }
    await load({ first: true });
  }

  root.replaceChildren(skeleton({ kind: 'text', lines: 8, label: 'Loading your order' }));
  if (!orderNumber) {
    notFound();
    return;
  }
  window.addEventListener('pagehide', stopPolling);
  await load({ first: true });
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'order-confirmation') {
  start();
}

// END OF FILE
