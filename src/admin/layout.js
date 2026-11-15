// @path: src/admin/layout.js
/**
 * layout.js (PLAN_P7 019): the shared admin shell: skip link, collapsible sidebar (a drawer on phones), top bar with
 * breadcrumbs and the signed-in person, and the main area. Call it AFTER initAdminPage() returned a context:
 *     const ctx = await initAdminPage();
 *     if (!ctx) return;
 *     const layout = mountAdminLayout({ ctx, title: 'Orders' });
 *     layout.content.append(...);
 * The page needs an empty <div id="admin-app"></div> in its HTML. The sidebar only HIDES links the person may not use;
 * the database decides what they can read (P7-04).
 * `ctx.who` is the camelCase object from adminAccessService.whoAmI(): { isStaff, roleKey, displayName, permissions } (P7-22).
 */
import { createDrawer } from '../components/drawer.js';
import { mountNotificationsBell } from './components/notifications-bell.js';
import { icon } from '../components/icons.js';
import { toast } from '../components/toast.js';
import { h } from '../core/dom.js';
import { authService } from '../services/auth-service.js';
import { ADMIN_HOME, buildBreadcrumbs, pageKeyFromPath } from './lib/breadcrumbs.js';
import { activeNavKey, roleLabel } from './lib/layout-state.js';
import { visibleNav } from './lib/nav-config.js';
import '../styles/components/basics.css';
import '../styles/admin/layout.css';

const COLLAPSE_KEY = 'sf-admin-sidebar-collapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(value) {
  try {
    localStorage.setItem(COLLAPSE_KEY, value ? '1' : '0');
  } catch {
    /* storage can be blocked: the choice just is not remembered */
  }
}

function buildNav(groups, activeKey) {
  return h('nav', { class: 'a-nav', 'aria-label': 'Admin' }, [
    h('a', { class: 'a-nav__brand', href: ADMIN_HOME }, 'Smart Fashion admin'),
    ...groups.map((group) =>
      h('div', { class: 'a-nav__group' }, [
        h('h2', { class: 'a-nav__heading' }, group.label),
        h(
          'ul',
          { class: 'a-nav__list' },
          group.items.map((item) =>
            h('li', {}, [
              h('a', { class: 'a-nav__link', href: item.href, 'aria-current': item.key === activeKey ? 'page' : undefined }, item.label),
            ]),
          ),
        ),
      ]),
    ),
  ]);
}

function buildCrumbs(label) {
  const crumbs = buildBreadcrumbs(location.pathname, label ? { label } : {});
  return h(
    'ol',
    { class: 'c-breadcrumbs' },
    crumbs.map((crumb) =>
      h('li', { class: 'c-breadcrumbs__item' }, [
        crumb.href ? h('a', { href: crumb.href }, crumb.label) : h('span', { 'aria-current': 'page' }, crumb.label),
      ]),
    ),
  );
}

/**
 * @param {{ ctx: { session: object|null, who: object|null }, title: string, breadcrumbLabel?: string, root?: HTMLElement }} options
 * @returns {{ content: HTMLElement, main: HTMLElement, setTitle: (text: string) => void,
 *             setBreadcrumbLabel: (text: string) => void, setActions: (nodes: Node[]) => void, topbarExtras: HTMLElement,
 *             bell: { refresh: () => Promise<unknown>, destroy: () => void }|null }}
 */
export function mountAdminLayout({ ctx, title, breadcrumbLabel, root } = {}) {
  if (!title) throw new Error('mountAdminLayout(): a title is required');
  const host = root || document.getElementById('admin-app');
  if (!host) throw new Error('mountAdminLayout(): the page needs <div id="admin-app"></div>');

  const who = ctx?.who || {};
  const groups = visibleNav(Array.isArray(who.permissions) ? who.permissions : []);
  const activeKey = activeNavKey(
    pageKeyFromPath(location.pathname),
    groups.flatMap((g) => g.items.map((i) => i.key)),
  );

  // Desktop sidebar
  const sidebar = h('aside', { class: 'a-sidebar', id: 'admin-sidebar' }, [buildNav(groups, activeKey)]);

  // Phone drawer (the same links, a second copy)
  const drawer = createDrawer({ label: 'Admin menu', side: 'left', content: buildNav(groups, activeKey) });
  drawer.el.classList.add('a-nav-drawer');

  const shell = h('div', { class: 'a-shell' });
  const collapseButton = h(
    'button',
    { type: 'button', class: 'a-topbar__button a-topbar__button--collapse', 'aria-controls': 'admin-sidebar', 'aria-label': 'Menu' },
    [icon('menu')],
  );
  const openDrawerButton = h('button', { type: 'button', class: 'a-topbar__button a-topbar__button--drawer', 'aria-label': 'Open menu' }, [
    icon('menu'),
  ]);
  function applyCollapsed(collapsed) {
    shell.classList.toggle('is-collapsed', collapsed);
    collapseButton.setAttribute('aria-expanded', String(!collapsed));
  }
  let collapsed = readCollapsed();
  applyCollapsed(collapsed);
  collapseButton.addEventListener('click', () => {
    collapsed = !collapsed;
    writeCollapsed(collapsed);
    applyCollapsed(collapsed);
  });
  openDrawerButton.addEventListener('click', () => drawer.open());

  // Top bar
  const crumbHost = h('nav', { class: 'a-topbar__crumbs', 'aria-label': 'Breadcrumb' }, [buildCrumbs(breadcrumbLabel)]);
  const topbarExtras = h('div', { class: 'a-topbar__extras' });
  const permissionList = Array.isArray(who.permissions) ? who.permissions : [];
  let bell = null;
  if (permissionList.includes('notifications.view')) {
    bell = mountNotificationsBell({ host: topbarExtras }); // display only: the database decides which rows come back (P7-11)
  }
  const signOut = h('button', { type: 'button', class: 'c-button c-button--secondary a-topbar__signout' }, 'Sign out');
  signOut.addEventListener('click', async () => {
    signOut.disabled = true;
    try {
      await authService.signOut();
      location.replace('/admin/login.html');
    } catch (error) {
      signOut.disabled = false;
      toast.fromError(error);
    }
  });
  const person = h('p', { class: 'a-topbar__person' }, [
    h('span', { class: 'a-topbar__name' }, who.displayName || ctx?.session?.email || 'Signed in'),
    h('span', { class: 'a-topbar__role' }, roleLabel(who.roleKey)),
  ]);
  const topbar = h('header', { class: 'a-topbar' }, [
    collapseButton,
    openDrawerButton,
    crumbHost,
    topbarExtras,
    person,
    h('a', { class: 'a-topbar__store', href: '/' }, 'View store'),
    signOut,
  ]);

  // Main area
  const titleEl = h('h1', { class: 'a-page__title' }, title);
  const actionsEl = h('div', { class: 'a-page__actions' });
  actionsEl.hidden = true;
  const content = h('div', { class: 'a-page__content' });
  const main = h('main', { class: 'a-main', id: 'main', tabindex: '-1' }, [
    h('div', { class: 'a-page__head' }, [titleEl, actionsEl]),
    content,
  ]);

  shell.append(
    h('a', { class: 'a-skip', href: '#main' }, 'Skip to content'),
    sidebar,
    h('div', { class: 'a-column' }, [topbar, main]),
  );
  host.replaceChildren(shell);
  document.title = `${title} | Smart Fashion admin`;

  return {
    content,
    main,
    topbarExtras,
    bell,
    setTitle(text) {
      titleEl.textContent = String(text ?? '');
      document.title = `${text} | Smart Fashion admin`;
    },
    setBreadcrumbLabel(text) {
      crumbHost.replaceChildren(buildCrumbs(text));
    },
    setActions(nodes) {
      actionsEl.replaceChildren(...nodes);
      actionsEl.hidden = nodes.length === 0;
    },
  };
}

// END OF FILE
