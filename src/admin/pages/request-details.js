// @path: src/admin/pages/request-details.js
/**
 * Request details (PLAN_P8_support 014): one support request for staff, opened as /admin/request-details.html?id=REQUEST_ID.
 * Shows the request number, customer or guest contact, related order, subject, category, date, priority, assignee, status,
 * attachments (file name and size only), the whole conversation (customer messages, staff replies with their honest email state,
 * private internal notes marked "Staff only") and the staff history. People with support.manage also get the action panel.
 * Internal notes are shown here only: customers never see them.
 * The page reads the database answer defensively (several possible field names), see DECISIONS_LOG P8G notes.
 */
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminSupportService } from '../../services/admin-support-service.js';
import { authorLabel, canManageSupport, categoryLabel, emailStatusLabel, priorityLabel, requestAlerts, requestDisplayName, supportStatusLabel } from '../lib/support-model.js';
import { createSupportActions } from '../components/support-actions.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/requests.css';

const LIST_URL = '/admin/requests.html';
const ORDER_URL = '/admin/order-details.html?id=';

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
  if (status === 'resolved') return 'good';
  if (status === 'closed') return 'neutral';
  if (status === 'pending_staff') return 'bad';
  return 'warn';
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

function fileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function messageAuthorType(m) {
  return m.author_type ?? m.sender_type ?? m.author_role ?? m.from ?? (m.is_staff ? 'staff' : 'customer');
}

function messageBody(m) {
  return String(m.body ?? m.message ?? m.text ?? '');
}

function messageCard(m, request) {
  const internal = Boolean(m.is_internal);
  const type = messageAuthorType(m);
  const who = m.author_name || m.actor_name || (type === 'customer' ? requestDisplayName(request) : authorLabel(type));
  const classes = ['a-requests__message', internal ? 'a-requests__message--note' : type === 'staff' ? 'a-requests__message--staff' : ''].filter(Boolean).join(' ');
  const emailText = !internal && type === 'staff' ? emailStatusLabel(m.email_status) : '';
  const files = Array.isArray(m.attachments) ? m.attachments : [];
  return h('li', { class: classes }, [
    h('p', { class: 'a-requests__message-head' }, [
      h('strong', {}, who),
      ` · ${internal ? 'Private note' : authorLabel(type)} · ${dateTime(m.created_at)}`,
      internal ? badge('Staff only', 'warn') : null,
      emailText ? badge(emailText, m.email_status === 'sent' ? 'good' : m.email_status === 'failed' ? 'bad' : 'neutral') : null,
    ]),
    h('p', { class: 'a-requests__message-text' }, messageBody(m)),
    files.length ? h('p', { class: 'a-orders__hint' }, `Attachments: ${files.map((f) => `${f.file_name || f.name || 'file'}${fileSize(f.size_bytes ?? f.size) ? ` (${fileSize(f.size_bytes ?? f.size)})` : ''}`).join(', ')}`) : null,
  ]);
}

function conversationPanel(messages, request) {
  const items = Array.isArray(messages) ? messages : [];
  const list = h('ol', { class: 'a-requests__thread' });
  if (items.length === 0) list.append(h('li', { class: 'a-timeline__empty' }, 'No messages yet.'));
  for (const m of items) list.append(messageCard(m, request));
  return panel('Conversation', h('p', { class: 'a-orders__hint' }, 'Private notes are marked "Staff only". Customers never see them.'), list);
}

function historyPanel(events) {
  const items = Array.isArray(events) ? events : [];
  if (items.length === 0) return null;
  const list = h('ol', { class: 'a-timeline__list' });
  for (const event of items) {
    const title = event.title || (event.from_status && event.to_status ? `${supportStatusLabel(event.from_status)} → ${supportStatusLabel(event.to_status)}` : words(event.action || event.event_type || 'Change'));
    list.append(
      h('li', { class: 'a-timeline__item' }, [
        h('p', { class: 'a-timeline__title' }, title),
        h('p', { class: 'a-timeline__meta' }, `${dateTime(event.created_at)} · ${event.actor_name || 'Staff'} · Staff only`),
      ]),
    );
  }
  return h('section', { class: 'a-timeline' }, [h('h2', { class: 'a-orders__heading' }, 'Staff history'), list]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const perms = ctx.who?.permissions ?? [];
  const canManage = canManageSupport(perms);
  const layout = mountAdminLayout({ ctx, title: 'Request details' });

  const requestId = new URLSearchParams(location.search).get('id') || '';
  const back = h('a', { class: 'a-orders__back', href: LIST_URL }, '← All requests');
  const status = h('p', { class: 'a-orders__status', role: 'status' });
  const body = h('div', { class: 'a-orders__details' });
  layout.content.append(back, status, body);

  if (!requestId) {
    status.textContent = 'No request was chosen. Go back to the list and open a request.';
    return;
  }

  let actions = null;

  function render(data) {
    const request = { ...(data.request || {}) };
    if (!request.id && request.request_id) request.id = request.request_id;
    if (!request.id) request.id = requestId;
    const order = data.order || null;
    const messages = data.messages || [];
    const assignees = data.assignees || [];
    document.title = `${request.ticket_number || 'Request'} | Smart Fashion admin`;

    const alerts = requestAlerts(request);
    const header = h('header', { class: 'a-orders__header' }, [
      h('h2', { class: 'a-orders__title' }, `${request.ticket_number || 'Request'}: ${request.subject || ''}`),
      h('p', { class: 'a-orders__sub' }, `Received ${dateTime(request.created_at)}`),
      h('p', { class: 'a-orders__badges' }, [
        badge(supportStatusLabel(request.status), statusTone(request.status)),
        badge(`${priorityLabel(request.priority)} priority`, request.priority === 'high' ? 'bad' : 'neutral'),
        ...alerts.map((a) => badge(a, 'warn')),
      ]),
    ]);

    const orderNumber = order?.order_number || request.order_number;
    const orderId = order?.id || request.order_id;
    const attachments = Array.isArray(request.attachments) ? request.attachments : Array.isArray(data.attachments) ? data.attachments : [];

    const detailsPanel = panel(
      'Request',
      facts([
        ['Request', request.ticket_number],
        ['From', requestDisplayName(request)],
        ['Email', request.email],
        ['Phone', request.phone],
        ['Customer type', request.is_guest ? 'Guest (no account)' : 'Account holder'],
        ['Related order', orderNumber ? (orderId ? h('a', { href: `${ORDER_URL}${orderId}` }, orderNumber) : orderNumber) : 'None'],
        ['Subject', request.subject],
        ['Category', categoryLabel(request.category)],
        ['Priority', priorityLabel(request.priority)],
        ['Assigned to', request.assignee_name || 'Not assigned'],
        ['Status', supportStatusLabel(request.status)],
        ['Received', dateTime(request.created_at)],
        ['Last message', dateTime(request.last_message_at)],
        [
          'Attachments',
          attachments.length ? attachments.map((f) => `${f.file_name || f.name || 'file'}${fileSize(f.size_bytes ?? f.size) ? ` (${fileSize(f.size_bytes ?? f.size)})` : ''}`).join(', ') : '',
        ],
      ]),
    );

    if (actions) actions.update({ ...data, request });
    else actions = createSupportActions({ data: { ...data, request, assignees }, canManage, onChanged: load });

    body.replaceChildren(
      header,
      h('div', { class: 'a-orders__grid' }, [
        h('div', { class: 'a-orders__main' }, [conversationPanel(messages, request), detailsPanel]),
        h('div', { class: 'a-orders__side' }, [actions.el, historyPanel(data.events || data.history)].filter(Boolean)),
      ]),
    );
  }

  async function load() {
    status.textContent = 'Loading';
    try {
      const data = await adminSupportService.get(requestId);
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
