// @path: src/admin/components/notifications-bell.js
/**
 * notifications-bell.js (PLAN_P7 043): the "Notifications" button in the admin top bar with an unread count and a
 * small panel of the latest notifications. Mounted by src/admin/layout.js for staff who hold notifications.view.
 * No live socket: the count is refreshed every minute while the tab is visible, and the list when the panel opens.
 *
 *   const bell = mountNotificationsBell({ host: layout.topbarExtras });   bell.refresh();   bell.destroy();
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { adminNotificationService } from '../../services/admin-notification-service.js';
import { badgeText, timeAgo } from '../lib/notification-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/notifications.css';

const POLL_MS = 60000;
const PANEL_LIMIT = 15;

/** @param {{ host: HTMLElement }} options */
export function mountNotificationsBell({ host } = {}) {
  if (!host) throw new Error('mountNotificationsBell(): host is required');
  let unread = 0;
  let open = false;
  let busy = false;
  let timer = null;
  let ticket = 0;

  const badge = h('span', { class: 'a-bell__badge', 'aria-hidden': 'true' });
  badge.hidden = true;
  const button = h(
    'button',
    { type: 'button', class: 'a-topbar__button a-bell__button', 'aria-expanded': 'false', 'aria-controls': 'a-bell-panel', 'aria-haspopup': 'true' },
    [h('span', { class: 'a-bell__label' }, 'Notifications'), badge],
  );
  const heading = h('h2', { class: 'a-bell__heading', id: 'a-bell-heading' }, 'Notifications');
  const markAll = h('button', { type: 'button', class: 'a-bell__link', onClick: () => run(() => adminNotificationService.markAllRead()) }, 'Mark all as read');
  const body = h('div', { class: 'a-bell__body' });
  const panel = h('div', { class: 'a-bell__panel', id: 'a-bell-panel', role: 'region', 'aria-labelledby': 'a-bell-heading' }, [
    h('div', { class: 'a-bell__head' }, [heading, markAll]),
    body,
  ]);
  panel.hidden = true;
  const root = h('div', { class: 'a-bell' }, [button, panel]);
  host.append(root);

  function setCount(n) {
    unread = Number.isFinite(n) && n > 0 ? n : 0;
    const text = badgeText(unread);
    badge.textContent = text;
    badge.hidden = text === '';
    button.setAttribute('aria-label', unread > 0 ? `Notifications, ${unread} unread` : 'Notifications, none unread');
  }

  async function refreshCount() {
    try {
      setCount(await adminNotificationService.unreadCount());
    } catch {
      /* a failed background check keeps the last number; the panel shows errors when it is opened */
    }
  }

  function item(n) {
    const title = n.href ? h('a', { class: 'a-bell__title', href: n.href }, n.title) : h('span', { class: 'a-bell__title' }, n.title);
    const actions = h('div', { class: 'a-bell__actions' });
    if (!n.isRead) actions.append(h('button', { type: 'button', class: 'a-bell__link', disabled: busy, onClick: () => run(() => adminNotificationService.markRead([n.id])) }, 'Mark as read'));
    actions.append(h('button', { type: 'button', class: 'a-bell__link', disabled: busy, onClick: () => run(() => adminNotificationService.dismiss(n.id)) }, 'Dismiss'));
    return h('li', { class: `a-bell__item a-bell__item--${n.severity}${n.isRead ? '' : ' is-unread'}` }, [
      h('p', { class: 'a-bell__line' }, [title, n.isRead ? '' : h('span', { class: 'c-sr-only' }, ' (unread)')]),
      n.body ? h('p', { class: 'a-bell__text' }, n.body) : '',
      h('p', { class: 'a-bell__meta' }, `${n.severityLabel} \u00b7 ${timeAgo(n.createdAt)}${n.isDemo ? ' \u00b7 demo' : ''}`),
      actions,
    ]);
  }

  async function loadList() {
    const mine = ++ticket;
    body.replaceChildren(h('p', { class: 'a-bell__note', role: 'status' }, 'Loading'));
    try {
      const { items, total } = await adminNotificationService.list({ limit: PANEL_LIMIT });
      if (mine !== ticket) return;
      markAll.hidden = !items.some((n) => !n.isRead);
      if (items.length === 0) {
        body.replaceChildren(h('p', { class: 'a-bell__note' }, 'No notifications. New orders and other events appear here.'));
        return;
      }
      body.replaceChildren(
        h('ul', { class: 'a-bell__list' }, items.map(item)),
        total > items.length ? h('p', { class: 'a-bell__note' }, `Showing the latest ${items.length} of ${total}.`) : '',
      );
    } catch (error) {
      if (mine !== ticket) return;
      body.replaceChildren(
        h('p', { class: 'a-bell__note', role: 'alert' }, 'We could not load notifications.'),
        h('button', { type: 'button', class: 'a-bell__link', onClick: loadList }, 'Try again'),
      );
      if (error?.details?.aborted !== true) toast.fromError(error);
    }
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    try {
      await action();
    } catch (error) {
      toast.fromError(error);
    }
    busy = false;
    await Promise.all([refreshCount(), open ? loadList() : Promise.resolve()]);
  }

  function setOpen(next, { returnFocus = false } = {}) {
    open = next;
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) loadList();
    else if (returnFocus) button.focus();
  }

  button.addEventListener('click', () => setOpen(!open));
  const onKey = (event) => {
    if (open && event.key === 'Escape') setOpen(false, { returnFocus: true });
  };
  const onClickOutside = (event) => {
    if (open && !root.contains(event.target)) setOpen(false);
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') refreshCount();
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', onClickOutside);
  document.addEventListener('visibilitychange', onVisible);

  setCount(0);
  refreshCount();
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') refreshCount();
  }, POLL_MS);

  return {
    el: root,
    refresh: () => Promise.all([refreshCount(), open ? loadList() : Promise.resolve()]),
    destroy() {
      clearInterval(timer);
      ticket += 1;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClickOutside);
      document.removeEventListener('visibilitychange', onVisible);
      root.remove();
    },
  };
}

// END OF FILE
