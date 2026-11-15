/**
 * Checkout page entry (PLAN_P5 014). Guest and signed-in, cart or Buy Now (/checkout?buy_now=<variantId>:<qty>).
 * EVERY number comes from the server quote (source.quote -> quote_cart). The page never adds up a price.
 * The order is made by the guarded payment flow (pages/lib/payment-flow.js): one order on a double click, retry on the SAME order.
 * The form is built once and never redrawn, so nothing typed is lost after an error.
 * The cart is emptied by checkoutService only after COD order creation or a server-confirmed payment; Buy Now never touches it.
 * Pay online opens Razorpay's own window; "paid" is believed only when the server's verify-payment answer says so.
 *
 * ASSUMED (unchecked): policy pages live at /pages/<slug> (slugs below, DECISIONS_LOG P2-22 says unconfirmed).
 */
import { initPage } from '../core/bootstrap.js';
import { announce } from '../core/a11y.js';
import { h } from '../core/dom.js';
import { isAbortError, normalizeError, userMessage } from '../core/errors.js';
import { formatMoney } from '../core/money.js';
import { buildLoginUrl, buildPath, getQuery } from '../core/router.js';
import { session as sessionStore } from '../core/storage.js';
import { createAddressForm } from '../components/address-form.js';
import { createCaptcha } from '../components/captcha.js';
import { createCheckoutSummary } from '../components/checkout-summary.js';
import { createPaymentMethods } from '../components/payment-methods.js';
import { createShippingOptions, shippingReasonText } from '../components/shipping-options.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { addressService } from '../services/address-service.js';
import { newIdempotencyKey } from '../services/checkout-service.js';
import { productService } from '../services/product-service.js';
import {
  BUY_NOW_PARAM,
  blockerText,
  checkoutErrorAdvice,
  cleanAddress,
  parseBuyNow,
  paymentOptions,
  placeOrderBlockers,
  validateAddress,
  validateContact,
} from './lib/checkout-state.js';
import { createCheckoutSource } from './lib/checkout-source.js';
import { confirmationUrl, rememberOrderToken } from './lib/guest-order-access.js';
import { createPaymentFlow } from './lib/payment-flow.js';
import { countdownLabel, formatCountdown, startReservationTimer } from './lib/reservation-timer.js';
import '../styles/pages/checkout.css';

const DRAFT_KEY = 'checkout-draft'; // what was typed (name, address, email). Never a card or a password.
const PIN_KEY = 'cart-pin'; // shared with the cart page
const TERMS_HREF = '/pages/terms';
const RETURNS_HREF = '/pages/returns';
const PRIVACY_HREF = '/pages/privacy';

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing, or the person is being sent to log in
  const root = document.getElementById('checkout-root');
  if (!root) return;

  // ---- what is being ordered: the cart, or one Buy Now line ---------------------------------------
  const rawBuyNow = getQuery().get(BUY_NOW_PARAM);
  const buyNow = rawBuyNow === null ? null : parseBuyNow(rawBuyNow);
  if (rawBuyNow !== null && !buyNow) {
    root.className = 'l-checkout l-checkout--empty';
    root.replaceChildren(emptyState({ title: 'That checkout link is not valid', message: 'Please choose your item again.', action: { label: 'Continue shopping', href: buildPath('shop') } }));
    return;
  }
  const source = createCheckoutSource({ buyNow });
  if (source.isEmpty()) {
    root.className = 'l-checkout l-checkout--empty';
    root.replaceChildren(emptyState({ title: 'Your cart is empty', message: 'Add something you love, then come back to check out.', action: { label: 'Start shopping', href: buildPath('shop') } }));
    return;
  }

  const signedIn = Boolean(state.session);
  const couponKey = source.kind === 'buy_now' ? 'buynow-coupon' : 'cart-coupon';
  let saved = [];
  if (signedIn) {
    try {
      saved = await addressService.list();
    } catch {
      saved = []; // saved addresses are a nicety: the person can type one
    }
  }

  // ---- page state -----------------------------------------------------------------------------
  let quote = null;
  let couponCode = sessionStore.get(couponKey, '') || '';
  let pincode = '';
  let termsAccepted = false;
  let busy = false; // an order is being placed
  let placing = false; // from the click until the outcome is known (cart changes are ignored meanwhile)
  let expired = false;
  let lastMethod = '';
  let controller = null;
  let sequence = 0;
  let scheduled = false;
  let summaryShown = false;
  let timer = null;
  const displayCache = new Map();

  // ---- parts -----------------------------------------------------------------------------------
  const flow = createPaymentFlow({
    newKey: newIdempotencyKey,
    createOrder: (key, input) => source.createOrder(key, input),
    startPayment: (orderId, token) => source.startPayment(orderId, token),
    openWindow: (payment, prefill) => source.openWindow(payment, prefill),
    confirmPayment: (orderId, result, token) => source.confirmPayment(orderId, result, token),
    onOrder: handleNewOrder,
  });

  const summary = createCheckoutSummary({
    formatMoney,
    onApplyCoupon: async (code) => {
      couponCode = code;
      sessionStore.set(couponKey, code);
      await refresh();
    },
    onRemoveCoupon: async () => {
      couponCode = '';
      sessionStore.remove(couponKey);
      await refresh();
    },
  });

  const draft = sessionStore.get(DRAFT_KEY, null);
  const initial = { ...(draft && typeof draft === 'object' ? draft : {}) };
  if (!initial.pincode && source.kind === 'cart') initial.pincode = sessionStore.get(PIN_KEY, '') || '';

  const addressForm = createAddressForm({
    signedIn,
    email: state.session?.email ?? '',
    savedAddresses: saved,
    initial,
    onChange: () => {
      saveDraft();
      updateButton();
    },
    onPinChange: (pin) => {
      pincode = pin;
      addressForm.setPinStatus('Checking delivery to this PIN code...', 'info');
      refresh();
    },
  });

  const shipping = createShippingOptions({ formatMoney });
  const payments = createPaymentMethods({
    formatMoney,
    onChange: ({ method }) => {
      if (method !== lastMethod) {
        lastMethod = method;
        refresh(); // the COD charge is part of the server total
      }
      updateButton();
    },
  });
  payments.update(paymentOptions(null, { pincodeKnown: false }), null);

  const captcha = signedIn ? null : createCaptcha();

  // ---- messages --------------------------------------------------------------------------------
  const noticeEl = h('div', { class: 'l-checkout__notice', role: 'alert', tabindex: '-1' });
  noticeEl.hidden = true;

  function hideNotice() {
    noticeEl.hidden = true;
    noticeEl.replaceChildren();
  }

  /** @param {string} text @param {{ tone?: 'error'|'warning'|'info', focus?: boolean, action?: { label: string, href?: string, onClick?: () => void } }} [options] */
  function showNotice(text, { tone = 'error', action, focus = true } = {}) {
    const parts = [h('span', {}, text)];
    if (action?.href) parts.push(' ', h('a', { href: action.href }, action.label));
    else if (action?.onClick) parts.push(' ', h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: action.onClick }, action.label));
    noticeEl.className = `l-checkout__notice l-checkout__notice--${tone}`;
    noticeEl.replaceChildren(...parts);
    noticeEl.hidden = false;
    if (focus) noticeEl.focus({ preventScroll: false });
  }

  // ---- terms, hint, button --------------------------------------------------------------------------
  const termsBox = h('input', {
    type: 'checkbox',
    id: 'sf-checkout-terms',
    onChange: (event) => {
      termsAccepted = event.target.checked;
      termsError.hidden = true;
      updateButton();
    },
  });
  const termsError = h('p', { class: 'l-checkout__terms-error', role: 'alert' });
  termsError.hidden = true;
  const termsRow = h('div', {}, [
    h('div', { class: 'l-checkout__terms' }, [
      termsBox,
      h('label', { for: 'sf-checkout-terms' }, [
        'I agree to the ',
        h('a', { href: TERMS_HREF, target: '_blank', rel: 'noopener noreferrer' }, 'terms and conditions'),
        ', the ',
        h('a', { href: RETURNS_HREF, target: '_blank', rel: 'noopener noreferrer' }, 'returns policy'),
        ' and the ',
        h('a', { href: PRIVACY_HREF, target: '_blank', rel: 'noopener noreferrer' }, 'privacy policy'),
        '.',
      ]),
    ]),
    termsError,
  ]);

  const hint = h('p', { class: 'c-field__hint', role: 'status' });
  hint.hidden = true;
  const placeButton = h('button', { type: 'button', class: 'c-button c-button--primary', onClick: placeOrder }, 'Place order');
  const secureNote = h('p', { class: 'l-checkout__secure' }, 'Payments are handled on Razorpay\u2019s secure page. Your card details never reach this site.');

  function blockers() {
    const address = addressForm.getAddress();
    return placeOrderBlockers({
      quote,
      contactValid: validateContact({ email: addressForm.getEmail(), signedIn }).valid,
      addressValid: address ? validateAddress(address).valid : false,
      paymentMethod: payments.getMethod(),
      codConfirmed: payments.isCodConfirmed(),
      termsAccepted,
      busy,
      expired,
    });
  }

  function updateButton() {
    const list = blockers();
    const method = payments.getMethod();
    const retrying = Boolean(flow.currentOrder()) && method === 'online' && !expired;
    let label = retrying ? 'Pay now' : method === 'cod' ? 'Place order (Cash on Delivery)' : 'Place order';
    if (quote && !busy) label += ` \u00b7 ${formatMoney(quote.total_minor)}`;
    placeButton.textContent = busy ? 'Placing your order...' : label;
    placeButton.classList.toggle('is-loading', busy);
    // Only these stop the click. The others are explained on click, so the person sees what to fix.
    placeButton.disabled = list.includes('busy') || list.includes('expired') || list.includes('empty') || list.includes('setup');
    const reason = list.find((code) => code !== 'busy');
    hint.textContent = reason ? blockerText(reason) : '';
    hint.hidden = !reason;
  }

  // ---- draft -----------------------------------------------------------------------------------
  function saveDraft() {
    const snap = addressForm.snapshot();
    if (snap.line1 || snap.full_name || snap.email) sessionStore.set(DRAFT_KEY, snap);
  }

  // ---- reservation countdown (starts once an online order exists) ---------------------------------
  function stopTimer() {
    timer?.stop();
    timer = null;
    summary.setCountdown('');
  }

  function startTimer(order) {
    stopTimer();
    if (order.paymentMethod !== 'online' || !order.expiresAt) return;
    timer = startReservationTimer({
      endsAt: order.expiresAt,
      onTick: (left) => summary.setCountdown(left > 0 ? `Your items are reserved for ${formatCountdown(left)}` : 'Your reserved time has run out.', left === 0 ? 'error' : left <= 60 ? 'warning' : 'info'),
      onAnnounce: (left) => announce(countdownLabel(left)),
      onExpire: () => {
        expired = true;
        flow.reset();
        showNotice('Your reserved time ran out, so this order was released.', { action: { label: 'Start again', onClick: startAgain } });
        updateButton();
      },
    });
  }

  function startAgain() {
    expired = false;
    flow.reset();
    stopTimer();
    hideNotice();
    refresh();
    updateButton();
  }

  // ---- the order ---------------------------------------------------------------------------------
  function handleNewOrder(order) {
    if (order.accessToken) rememberOrderToken(order.orderNumber, order.accessToken);
    startTimer(order);
    if (addressForm.wantsToSave()) {
      // Best effort: an address that could not be saved is not a failed order.
      Promise.resolve(addressService.create(cleanAddress(addressForm.getAddress()))).catch(() => {});
    }
  }

  function goToConfirmation(order) {
    stopTimer();
    sessionStore.remove(DRAFT_KEY);
    location.assign(confirmationUrl(buildPath('order-confirmation', { orderNumber: order.orderNumber }), order.accessToken));
  }

  function setBusy(next) {
    busy = next;
    addressForm.setDisabled(next);
    payments.setDisabled(next);
    summary.setBusy(next);
    updateButton();
  }

  function reviewAction() {
    return source.kind === 'cart' ? { label: 'Review your cart', href: buildPath('cart') } : { label: 'Back to shop', href: buildPath('shop') };
  }

  async function placeOrder() {
    if (busy || flow.isRunning()) return;
    hideNotice();
    termsError.hidden = true;

    if (!addressForm.validate()) {
      showNotice('Please check the highlighted fields.');
      return;
    }
    const list = blockers();
    const first = list.find((code) => code !== 'busy');
    if (first) {
      if (first === 'terms') {
        termsError.textContent = blockerText('terms');
        termsError.hidden = false;
        termsBox.focus();
      } else {
        showNotice(blockerText(first), { tone: 'warning' });
      }
      return;
    }
    if (captcha && captcha.getToken() === null) {
      showNotice('Please complete the security check first.', { tone: 'warning' });
      return;
    }

    const address = addressForm.getAddress();
    const method = payments.getMethod();
    const email = addressForm.getEmail();
    const appliedCoupon = quote?.coupon?.valid ? quote.coupon.code : undefined;
    const shippingMethod = shipping.getMethod() || undefined;
    const input = {
      address,
      shippingMethod,
      paymentMethod: method,
      couponCode: appliedCoupon,
      captchaToken: captcha?.getToken() || undefined,
      guestEmail: email,
    };
    // A new key is used only when WHAT is ordered changes; a retry after a failed payment keeps the same order.
    const fingerprint = JSON.stringify([source.lineKey(), email, cleanAddress(address), method, appliedCoupon ?? '', shippingMethod ?? '']);

    placing = true;
    setBusy(true);
    try {
      const outcome = await flow.run(input, { fingerprint, prefill: { name: address.full_name, email, contact: address.phone } });
      if (outcome.kind === 'cod' || outcome.kind === 'paid') {
        goToConfirmation(outcome.order);
        return; // stay "busy" while the browser moves on
      }
      if (outcome.kind === 'pending') {
        toast.info(outcome.note);
        goToConfirmation(outcome.order); // the confirmation page keeps checking
        return;
      }
      placing = false;
      setBusy(false);
      if (outcome.kind === 'expired') {
        expired = true;
        stopTimer();
        showNotice(outcome.message, { action: { label: 'Start again', onClick: startAgain } });
        updateButton();
        return;
      }
      // failed: the order is kept; pressing the button again retries payment on the SAME order
      showNotice(outcome.message, { tone: outcome.dismissed ? 'warning' : 'error' });
      updateButton();
    } catch (error) {
      placing = false;
      captcha?.reset();
      setBusy(false);
      const safe = normalizeError(error);
      const advice = checkoutErrorAdvice(safe);
      if (advice.action === 'review_cart') {
        showNotice(advice.message, { action: reviewAction() });
        refresh();
      } else if (advice.action === 'restart') {
        expired = true;
        showNotice(advice.message, { action: { label: 'Start again', onClick: startAgain } });
      } else if (advice.action === 'sign_in') {
        showNotice(advice.message, { action: { label: 'Log in', href: buildLoginUrl() } });
      } else {
        showNotice(advice.message);
      }
      updateButton();
    }
  }

  // ---- the server quote ------------------------------------------------------------------------------
  async function loadDisplay(variantIds) {
    const missing = variantIds.filter((id) => !displayCache.has(id));
    if (missing.length === 0 || typeof productService.getVariantDisplay !== 'function') return;
    try {
      const found = (await productService.getVariantDisplay(missing)) ?? {};
      for (const id of missing) displayCache.set(id, found[id] ?? null);
    } catch {
      /* pictures are a nicety */
    }
  }

  function showQuote(next) {
    quote = next;
    if (quote.coupon && quote.coupon.valid === false) {
      couponCode = ''; // a rejected code is forgotten, so it is not sent again on every change
      sessionStore.remove(couponKey);
    }
    if (!summaryShown) {
      summaryCol.replaceChildren(summary.el);
      summaryShown = true;
    }
    summary.update({ quote, display: displayCache, couponCode, pincode });
    shipping.update(quote, pincode);
    payments.update(paymentOptions(quote, { pincodeKnown: Boolean(pincode) }), quote.cod_charge_minor);
    if (pincode) {
      if (quote.shipping?.serviceable) addressForm.setPinStatus('Delivery is available to this PIN code.', 'success');
      else addressForm.setPinStatus(shippingReasonText(quote.shipping?.reason) ?? 'We cannot deliver to this PIN code.', 'error');
    } else {
      addressForm.setPinStatus('');
    }
    if (Array.isArray(quote.price_changes) && quote.price_changes.length > 0) {
      showNotice('A price changed since you added your items. Please check the total before you order.', { tone: 'warning', focus: false });
    }
    announce(`Order total ${formatMoney(quote.total_minor)}.`);
    updateButton();
  }

  async function refresh() {
    if (controller) controller.abort();
    controller = new AbortController();
    const mine = (sequence += 1);
    if (source.isEmpty()) {
      showEmptyNow();
      return;
    }
    try {
      const next = await source.quote({ couponCode: couponCode || undefined, pincode: pincode || undefined, paymentMethod: payments.getMethod() || undefined, signal: controller.signal });
      if (mine !== sequence) return;
      if (!next.lines.length) {
        showEmptyNow();
        return;
      }
      await loadDisplay(next.lines.map((l) => l.variant_id));
      if (mine !== sequence) return;
      showQuote(next);
    } catch (error) {
      if (isAbortError(error) || mine !== sequence) return;
      if (!quote) {
        root.className = 'l-checkout l-checkout--empty';
        root.replaceChildren(errorState({ error, title: 'We could not load your checkout', onRetry: () => location.reload() }));
        return;
      }
      showNotice(userMessage(error), { tone: 'warning', focus: false });
    }
  }

  function showEmptyNow() {
    stopTimer();
    root.className = 'l-checkout l-checkout--empty';
    root.replaceChildren(emptyState({ title: 'Your cart is empty', message: 'Add something you love, then come back to check out.', action: { label: 'Start shopping', href: buildPath('shop') } }));
  }

  // ---- layout (built once; never redrawn) ---------------------------------------------------------------
  const summaryCol = h('div', { class: 'l-checkout__summary' }, [skeleton({ kind: 'text', lines: 6, label: 'Loading your order' })]);
  const reviewSection = h('section', { class: 'l-checkout__section', 'aria-labelledby': 'sf-checkout-review' }, [
    h('h2', { class: 'l-checkout__heading', id: 'sf-checkout-review' }, 'Review and place order'),
    h('div', { class: 'l-checkout__body' }, [termsRow, captcha ? captcha.el : null, noticeEl, hint, h('div', { class: 'l-checkout__actions' }, [placeButton, secureNote])]),
  ]);
  const main = h('div', { class: 'l-checkout__main' }, [
    source.kind === 'buy_now' ? h('p', { class: 'l-checkout__buynow' }, 'You are buying one item. Your cart is not changed.') : null,
    signedIn ? null : h('p', { class: 'l-checkout__guest' }, ['Have an account? ', h('a', { href: buildLoginUrl() }, 'Log in'), ' for faster checkout, or continue as a guest.']),
    h('section', { class: 'l-checkout__section' }, [addressForm.el]),
    h('section', { class: 'l-checkout__section' }, [shipping.el]),
    h('section', { class: 'l-checkout__section' }, [payments.el]),
    reviewSection,
  ]);
  root.className = 'l-checkout';
  root.replaceChildren(main, summaryCol);
  shipping.update(null, '');
  updateButton();

  // Cart changes (also from another tab) need a fresh quote. Ignored while an order is being placed:
  // the cart is emptied on purpose just before the confirmation page opens.
  source.subscribe(() => {
    if (scheduled || placing) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!placing) refresh();
    });
  });

  await refresh();
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'checkout') {
  start();
}

// END OF FILE
