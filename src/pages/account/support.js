// @path: src/pages/account/support.js
/**
 * account/support.js (PLAN_P6 033): the customer's own support requests and one request's conversation.
 * Section module loaded by src/pages/account.js for /account/support. Exports render({ shell, session, params }).
 *  - List: supportService.listMyRequests(). A row opens /account/support?ticket=<id> (same route, so no new route is needed).
 *  - Thread: supportService.getThread(id) (customer messages and staff replies; internal notes are never returned) and a reply box.
 *  - Reply: supportService.reply(id, text, key). The server has no idempotency key for replies, so the button is disabled while sending.
 *  - New requests are made on /contact (item 036).
 * Request status words are shown as stored (humanized): status-labels.js has no support map yet (DECISIONS_LOG P6-16).
 */
import { h } from '../../core/dom.js';
import { announce } from '../../core/a11y.js';
import { formatDate } from '../../core/format.js';
import { getQuery } from '../../core/router.js';
import { toast } from '../../components/toast.js';
import { createFormField } from '../../components/form-field.js';
import { supportService } from '../../services/support-service.js';
import { MESSAGE_MAX, validateReply } from '../lib/support-form-state.js';
import '../../styles/pages/account-support.css';

function humanize(value) {
  const text = String(value || '').replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function ticketRow(ticket) {
  return h('li', { class: 'c-account__order-card' }, [
    h('div', { class: 'c-account__order-main' }, [
      h('a', { class: 'c-account__order-link', href: `/account/support?ticket=${encodeURIComponent(ticket.id)}` }, ticket.subject || 'Support request'),
      h('p', { class: 'c-account__order-meta' }, [
        ticket.ticket_number ? `${ticket.ticket_number} · ` : '',
        `Last update ${formatDate(ticket.last_message_at || ticket.created_at, 'date')}`,
      ]),
    ]),
    h('div', { class: 'c-account__order-status' }, [h('span', { class: 'c-account__badge c-account__badge--neutral' }, humanize(ticket.status))]),
  ]);
}

async function renderList(shell) {
  shell.setTitle('Support requests');
  shell.setLoading('Loading your support requests');
  let tickets;
  try {
    tickets = await supportService.listMyRequests();
  } catch (error) {
    shell.showError(error, { onRetry: () => renderList(shell) });
    return;
  }
  const list = Array.isArray(tickets) ? tickets : [];
  const newLink = h('p', {}, [h('a', { href: '/contact' }, 'Contact us about something new')]);
  if (list.length === 0) {
    shell.show(h('p', { class: 'c-account__empty' }, 'You have no support requests yet.'), newLink);
  } else {
    shell.show(
      h('p', { class: 'c-account__summary' }, `${list.length} ${list.length === 1 ? 'request' : 'requests'}`),
      h('ul', { class: 'c-account__order-cards' }, list.map(ticketRow)),
      newLink,
    );
  }
  shell.focusHeading();
}

function messageItem(message) {
  const mine = message.from === 'customer';
  return h('li', { class: `c-account-support__message c-account-support__message--${mine ? 'customer' : 'staff'}` }, [
    h('p', { class: 'c-account-support__who' }, [h('strong', {}, mine ? 'You' : 'Smart Fashion support'), ` · ${formatDate(message.created_at, 'datetime')}`]),
    h('p', { class: 'c-account-support__body' }, message.body),
  ]);
}

async function renderThread(shell, id, flash = '') {
  shell.setTitle('Support request');
  shell.setLoading('Loading your conversation');
  let thread;
  try {
    thread = await supportService.getThread(id);
  } catch (error) {
    if (error?.code === 'NOT_FOUND') {
      shell.show(h('p', { class: 'c-account__empty' }, ['We could not find this request in your account. ', h('a', { href: '/account/support' }, 'Back to your requests')]));
      return;
    }
    shell.showError(error, { onRetry: () => renderThread(shell, id) });
    return;
  }

  const messages = Array.isArray(thread.messages) ? thread.messages : [];
  const closed = String(thread.status || '') === 'closed';
  const idempotencyKey = crypto.randomUUID();

  let replyBlock;
  if (closed) {
    replyBlock = h('p', {}, ['This request is closed. ', h('a', { href: '/contact' }, 'Contact us'), ' if you still need help.']);
  } else {
    const field = createFormField({ label: 'Your reply', name: 'support-reply', as: 'textarea', rows: 4, maxlength: MESSAGE_MAX, required: true });
    const error = h('p', { class: 'c-account-support__error', role: 'alert' });
    const send = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Send reply');
    const form = h('form', { class: 'c-account-support__form', novalidate: true }, [field.el, error, h('div', {}, [send])]);
    let busy = false;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      error.textContent = '';
      const check = validateReply(field.getValue());
      if (!check.ok) {
        field.setError(check.error);
        field.control.focus();
        return;
      }
      field.setError(null);
      busy = true;
      send.disabled = true;
      try {
        await supportService.reply(thread.id, check.clean, idempotencyKey);
        const message = 'Your reply was sent.';
        announce(message);
        await renderThread(shell, id, message);
      } catch (e) {
        busy = false;
        send.disabled = false;
        error.textContent = e?.message || 'We could not send your reply. Please try again.';
        toast.fromError(e);
      }
    });
    replyBlock = form;
  }

  shell.setTitle(thread.subject || 'Support request');
  shell.show(
    h('p', {}, [h('a', { href: '/account/support' }, 'Back to your requests')]),
    h('p', { class: 'c-account__summary' }, `${thread.ticket_number ? `${thread.ticket_number} · ` : ''}Status: ${humanize(thread.status)}`),
    flash ? h('p', { class: 'c-account-support__flash', role: 'status' }, flash) : null,
    messages.length
      ? h('ul', { class: 'c-account-support__thread' }, messages.map(messageItem))
      : h('p', { class: 'c-account__empty' }, 'No messages yet.'),
    replyBlock,
  );
  shell.focusHeading();
}

/** @param {{ shell: object, session?: object, params?: object }} ctx */
export async function render({ shell }) {
  const id = getQuery().get('ticket');
  if (id) await renderThread(shell, id);
  else await renderList(shell);
}

// END OF FILE
