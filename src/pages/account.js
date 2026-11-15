/**
 * account.js (PLAN_P6 025): entry for ALL account sections (one template, account.html).
 *  - initPage({ protect: true }), then draws the shell (024) and the section for the address.
 *  - Overview (/account) is drawn here. Other sections are modules in src/pages/account/<name>.js
 *    (026-034), each exporting: async function render({ shell, session, params }).
 *    Loaded with import.meta.glob, so a missing module shows a plain notice instead of breaking the build.
 * ASSUMED (not seen): initPage in core/bootstrap.js; authService/profileService/orderService named exports;
 * core/status-labels.js (optional: orderStatusLabel if it exists).
 */
import { initPage } from '../core/bootstrap.js';
import { h } from '../core/dom.js';
import { formatMoney } from '../core/money.js';
import { formatDate } from '../core/format.js';
import { matchRoute } from '../core/router.js';
import * as statusLabels from '../core/status-labels.js';
import { authService } from '../services/auth-service.js';
import { profileService } from '../services/profile-service.js';
import { orderService } from '../services/order-service.js';
import { createAccountShell } from '../components/account-shell.js';
import { ACCOUNT_SECTIONS } from './lib/account-nav.js';
import '../styles/pages/account.css';

// Route name -> section module file name (without .js).
const SECTION_MODULE = Object.freeze({
  'account-profile': 'profile',
  'account-orders': 'orders',
  'account-order': 'order',
  'account-addresses': 'addresses',
  'account-returns': 'returns',
  'account-support': 'support',
  'account-settings': 'settings',
});
const SECTION_KEY = Object.freeze({
  account: 'overview',
  'account-profile': 'profile',
  'account-orders': 'orders',
  'account-order': 'orders',
  'account-addresses': 'addresses',
  'account-returns': 'returns',
  'account-support': 'support',
  'account-settings': 'settings',
});
const loaders = import.meta.glob('./account/*.js');

function humanize(value) {
  const text = String(value || '').replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function orderStatusText(status) {
  const fn = statusLabels.orderStatusLabel;
  return typeof fn === 'function' ? fn(status) : humanize(status);
}

function orderTotal(order) {
  const minor = order?.totals?.total_minor ?? order?.total_minor;
  return Number.isInteger(minor) ? formatMoney(minor) : '';
}

function recentOrdersBlock(orders) {
  if (!orders.length) {
    return h('p', { class: 'c-account__empty' }, [
      'You have not placed an order yet. ',
      h('a', { href: '/shop' }, 'Start shopping'),
    ]);
  }
  const rows = orders.map((o) =>
    h('li', { class: 'c-account__order-row' }, [
      h('a', { href: `/account/orders/${encodeURIComponent(o.id)}` }, `Order ${o.order_number}`),
      h('span', {}, ` ${formatDate(o.placed_at, 'date')}`),
      h('span', {}, ` · ${orderStatusText(o.order_status)}`),
      orderTotal(o) ? h('span', {}, ` · ${orderTotal(o)}`) : null,
    ]),
  );
  return h('ul', { class: 'c-account__order-list' }, rows);
}

async function renderOverview(shell) {
  shell.setLoading();
  // Each part loads on its own: one failing part must not hide the others.
  const [profileResult, ordersResult] = await Promise.allSettled([
    profileService.getProfile(),
    orderService.listMyOrders({ page: 1 }),
  ]);
  if (profileResult.status === 'rejected' && ordersResult.status === 'rejected') {
    shell.showError(ordersResult.reason, { onRetry: () => renderOverview(shell) });
    return;
  }
  const name = profileResult.status === 'fulfilled' ? profileResult.value?.full_name : '';
  const ordersPage = ordersResult.status === 'fulfilled' ? ordersResult.value : null;
  const recent = (ordersPage?.items ?? []).slice(0, 3);

  const summary = ordersPage
    ? h('p', { class: 'c-account__summary' }, `Orders placed: ${ordersPage.total ?? recent.length}`)
    : h('p', { class: 'c-account__summary' }, 'Your orders could not be loaded right now.');

  const quickLinks = h(
    'ul',
    { class: 'c-account__quick' },
    ACCOUNT_SECTIONS.filter((s) => s.key !== 'overview').map((s) =>
      h('li', {}, [h('a', { href: s.href }, s.label)]),
    ),
  );

  shell.show(
    h('h2', { class: 'c-account__subtitle' }, name ? `Welcome back, ${name}` : 'Welcome back'),
    summary,
    h('h3', {}, 'Recent orders'),
    ordersPage ? recentOrdersBlock(recent) : null,
    ordersPage && ordersPage.total > recent.length
      ? h('p', {}, [h('a', { href: '/account/orders' }, 'See all orders')])
      : null,
    h('h3', {}, 'Quick links'),
    quickLinks,
  );
}

async function renderSection(shell, session, hit) {
  const file = SECTION_MODULE[hit.route.name];
  const loader = file ? loaders[`./account/${file}.js`] : null;
  if (!loader) {
    shell.show(h('p', {}, 'This section is not available yet.'));
    return;
  }
  shell.setLoading();
  try {
    const mod = await loader();
    await mod.render({ shell, session, params: hit.params });
  } catch (error) {
    shell.showError(error, { onRetry: () => renderSection(shell, session, hit) });
  }
}

async function main() {
  await initPage({ protect: true });
  const mount = document.getElementById('main');
  const hit = matchRoute(window.location.pathname);
  const name = hit?.route?.name ?? 'account';
  const shell = createAccountShell({
    mount,
    section: SECTION_KEY[name] ?? 'overview',
    session: authService.getSession(),
    signOut: () => authService.signOut(),
  });
  if (!shell) return; // not signed in: already being sent to /login?next=
  if (name === 'account' || !hit) {
    await renderOverview(shell);
  } else {
    await renderSection(shell, authService.getSession(), hit);
  }
}

main();

// END OF FILE
