// @path: src/admin/pages/customer-details.js
/**
 * Customer details (PLAN_P8-F 013): one customer for staff, opened as /admin/customer-details.html?id=CUSTOMER_ID.
 * Shows name, email, registration date, status, order count and lifetime value (both worked out by the database),
 * saved addresses, order history, returns, support requests, deletion requests and the staff history (notes, edits,
 * status changes). People with customers.manage also get the action panel. No password or login secret is ever shown.
 */
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminCustomerService } from '../../services/admin-customer-service.js';
import { accountStatusLabel, canManageCustomers, customerAlerts, customerDisplayName } from '../lib/customer-model.js';
import { rupees } from '../lib/customers-csv.js';
import { createCustomerActions } from '../components/customer-actions.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/customers.css';

const LIST_URL = '/admin/customers.html';
const ORDER_URL = '/admin/order-details.html?id=';
const RETURN_URL = '/admin/return-details.html?id=';

const EVENT_LABELS = { note: 'Staff note', status_change: 'Status change', profile_edit: 'Details edited' };
const FIELD_LABELS = { name: 'name', phone: 'phone' };

function money(minor) {
  const text = rupees(minor);
  if (text === '') return '₹0.00';
  const [whole, paise] = text.split('.');
  const negative = whole.startsWith('-');
  return `${negative ? '-' : ''}₹${Number(negative ? whole.slice(1) : whole).toLocaleString('en-IN')}.${paise ?? '00'}`;
}

function dateTime(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function words(value) {
  const text = String(value ?? '').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function statusTone(status) {
  if (status === 'active') return 'good';
  if (status === 'disabled') return 'bad';
  if (status === 'restricted') return 'warn';
  return 'neutral';
}

function facts(rows) {
  const dl = h('dl', { class: 'a-orders__facts' });
  for (const [label, value] of rows) {
    if (value === null || value === undefined || value === '') continue;
    dl.append(h('dt', {}, label), h('dd', {}, value));
  }
  return dl;
}

function panel(title, ...children) {
  return h('section', { class: 'a-orders__panel' }, [h('h2', { class: 'a-orders__heading' }, title), ...children]);
}

function table(caption, heads, rows, endCols = []) {
  const head = h('tr', {}, heads.map((t, i) => h('th', { scope: 'col', class: endCols.includes(i) ? 'a-orders__end' : '' }, t)));
  const body = rows.map((cells) =>
    h('tr', {}, cells.map((c, i) => h('td', { class: endCols.includes(i) ? 'a-orders__end' : '' }, c === null || c === undefined || c === '' ? '—' : c))),
  );
  return h('div', { class: 'a-orders__scroll' }, [h('table', { class: 'a-orders__table' }, [h('caption', { class: 'c-sr-only' }, caption), h('thead', {}, head), h('tbody', {}, body)])]);
}

function eventTitle(event) {
  if (event.event_type === 'status_change' && event.from_status && event.to_status) {
    return `${accountStatusLabel(event.from_status)} → ${accountStatusLabel(event.to_status)}`;
  }
  if (event.event_type === 'profile_edit') {
    const fields = Array.isArray(event.metadata?.fields) ? event.metadata.fields.map((f) => FIELD_LABELS[f] || f) : [];
    return fields.length ? `Details edited (${fields.join(', ')})` : 'Details edited';
  }
  return EVENT_LABELS[event.event_type] || words(event.event_type || 'Event');
}

function historyPanel(events) {
  const list = h('ol', { class: 'a-timeline__list' });
  const items = Array.isArray(events) ? events : [];
  if (items.length === 0) list.append(h('li', { class: 'a-timeline__empty' }, 'No staff history yet.'));
  for (const event of items) {
    list.append(
      h('li', { class: 'a-timeline__item' }, [
        h('p', { class: 'a-timeline__title' }, eventTitle(event)),
        h('p', { class: 'a-timeline__meta' }, `${dateTime(event.created_at)} · ${event.actor_name || 'Staff'} · Staff only`),
        event.reason ? h('p', { class: 'a-timeline__text a-customers__text' }, String(event.reason)) : null,
      ]),
    );
  }
  return h('section', { class: 'a-timeline' }, [h('h2', { class: 'a-orders__heading' }, 'Staff history'), list]);
}

function addressCard(a) {
  const lines = [a.full_name, a.line1, a.line2, a.landmark, [a.city, a.state, a.pincode].filter(Boolean).join(', '), a.phone].filter(Boolean);
  const tags = [a.is_default_shipping ? 'Default shipping' : '', a.is_default_billing ? 'Default billing' : ''].filter(Boolean);
  return h('li', { class: 'a-customers__address' }, [
    h('p', { class: 'a-customers__address-label' }, [a.label ? String(a.label) : 'Address', ...tags.map((t) => badge(t, 'neutral'))]),
    ...lines.map((line) => h('p', { class: 'a-customers__address-line' }, String(line))),
  ]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const perms = ctx.who?.permissions ?? [];
  const canManage = canManageCustomers(perms);
  const layout = mountAdminLayout({ ctx, title: 'Customer details' });

  const customerId = new URLSearchParams(location.search).get('id') || '';
  const back = h('a', { class: 'a-orders__back', href: LIST_URL }, '← All customers');
  const status = h('p', { class: 'a-orders__status', role: 'status' });
  const body = h('div', { class: 'a-orders__details' });
  layout.content.append(back, status, body);

  if (!customerId) {
    status.textContent = 'No customer was chosen. Go back to the list and open a customer.';
    return;
  }

  let actions = null;

  function render(data) {
    const { customer } = data;
    const addresses = data.addresses || [];
    const orders = data.orders || [];
    const returns = data.returns || [];
    const tickets = data.tickets || [];
    const deletions = data.deletion_requests || [];
    document.title = `${customerDisplayName(customer)} | Smart Fashion admin`;

    const alerts = customerAlerts(customer).filter((a) => !/disabled|restricted/i.test(a));
    const header = h('header', { class: 'a-orders__header' }, [
      h('h2', { class: 'a-orders__title' }, customerDisplayName(customer)),
      h('p', { class: 'a-orders__sub' }, `Registered ${dateTime(customer.created_at)}`),
      h('p', { class: 'a-orders__badges' }, [
        badge(accountStatusLabel(customer.account_status), statusTone(customer.account_status)),
        customer.is_staff ? badge('Staff member', 'neutral') : null,
        customer.is_demo ? badge('Demo data', 'neutral') : null,
        ...alerts.map((a) => badge(a, 'warn')),
      ]),
    ]);

    const detailsPanel = panel(
      'Customer',
      facts([
        ['Name', customer.name],
        ['Email', customer.email],
        ['Email confirmed', customer.email_confirmed ? 'Yes' : 'No'],
        ['Phone', customer.phone],
        ['Registered', dateTime(customer.created_at)],
        ['Last sign-in', customer.last_sign_in_at ? dateTime(customer.last_sign_in_at) : 'Never'],
        ['Marketing emails', customer.marketing_opt_in ? 'Agreed' : 'Not agreed'],
        ['Status', accountStatusLabel(customer.account_status)],
        ['Status reason', customer.status_reason],
        ['Status changed', customer.status_changed_at ? dateTime(customer.status_changed_at) : ''],
        ['Orders', String(customer.order_count ?? 0)],
        ['Lifetime value', money(customer.lifetime_value_minor)],
        ['Last order', customer.last_order_at ? dateTime(customer.last_order_at) : 'No orders'],
      ]),
      h('p', { class: 'a-orders__hint' }, 'Orders and lifetime value count only paid or delivered orders (refunds taken off). Orders placed as a guest are not linked to an account.'),
    );

    const ordersPanel = panel(
      `Orders (${orders.length})`,
      orders.length
        ? table(
            'Orders of this customer',
            ['Order', 'Placed', 'Items', 'Status', 'Payment', 'Total'],
            orders.map((o) => [
              h('a', { href: `${ORDER_URL}${o.id}` }, o.order_number),
              dateTime(o.placed_at),
              String(o.item_count ?? 0),
              words(o.order_status),
              `${words(o.payment_status)} (${o.payment_method === 'cod' ? 'Cash on delivery' : 'Online'})`,
              money(o.total_minor),
            ]),
            [2, 5],
          )
        : h('p', { class: 'a-orders__hint' }, 'No orders linked to this account.'),
    );

    const returnsPanel = panel(
      `Returns (${returns.length})`,
      returns.length
        ? table(
            'Returns of this customer',
            ['Order', 'Type', 'Status', 'Requested'],
            returns.map((r) => [h('a', { href: `${RETURN_URL}${r.id}` }, r.order_number), words(r.request_type), words(r.status), dateTime(r.created_at)]),
          )
        : h('p', { class: 'a-orders__hint' }, 'No return requests.'),
    );

    const ticketsPanel = panel(
      `Support requests (${tickets.length})`,
      tickets.length
        ? table(
            'Support requests of this customer',
            ['Number', 'Subject', 'Category', 'Status', 'Last message'],
            tickets.map((t) => [t.ticket_number, t.subject, words(t.category), words(t.status), dateTime(t.last_message_at || t.created_at)]),
          )
        : h('p', { class: 'a-orders__hint' }, 'No support requests.'),
    );

    const addressesPanel = panel(
      `Saved addresses (${addresses.length})`,
      addresses.length ? h('ul', { class: 'a-customers__addresses' }, addresses.map(addressCard)) : h('p', { class: 'a-orders__hint' }, 'No saved addresses.'),
    );

    const deletionPanel = deletions.length
      ? panel(
          'Account deletion requests',
          table(
            'Account deletion requests',
            ['Requested', 'Status', 'Scheduled for'],
            deletions.map((d) => [dateTime(d.requested_at), words(d.status), d.scheduled_for ? dateTime(d.scheduled_for) : '']),
          ),
        )
      : null;

    if (actions) actions.update(data);
    else actions = createCustomerActions({ data, canManage, onChanged: load });

    body.replaceChildren(
      header,
      h('div', { class: 'a-orders__grid' }, [
        h('div', { class: 'a-orders__main' }, [detailsPanel, ordersPanel, returnsPanel, ticketsPanel, addressesPanel, deletionPanel].filter(Boolean)),
        h('div', { class: 'a-orders__side' }, [actions.el, historyPanel(data.events)]),
      ]),
    );
  }

  async function load() {
    status.textContent = 'Loading';
    try {
      const data = await adminCustomerService.get(customerId);
      status.textContent = '';
      render(data);
    } catch (error) {
      status.textContent = `${userMessage(error)} Go back to the list, or reload the page.`;
    }
  }

  await load();
}

main();

// END OF FILE
