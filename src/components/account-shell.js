/**
 * account-shell.js (PLAN_P6 024): the frame around every account section (heading, sidebar, content area).
 *
 * The shell does NOT talk to services. The caller (src/pages/account.js) passes the signed-in session and a signOut function,
 * so this file has no assumed service paths. It shows no private data: only the email that the session already holds.
 *
 *   const shell = createAccountShell({ mount: main, section: 'orders', title: 'Orders', session, signOut });
 *   if (!shell) return;              // null = visitor is not signed in; the page is already being sent to /login?next=
 *   shell.setLoading();              // skeleton while the section loads
 *   shell.show(node1, node2);        // replace the content
 *   shell.showError(error, { onRetry });
 *
 * Mobile: the menu is collapsed behind a button (aria-expanded). Desktop: the menu is always visible beside the content.
 */
import { h, replaceContent } from '../core/dom.js';
import { announce } from '../core/a11y.js';
import { ACCOUNT_SECTIONS, sectionForPath, loginRedirectUrl } from '../pages/lib/account-nav.js';
import { toast } from './toast.js';
import { errorState, skeleton } from './states.js';
import '../styles/components/basics.css';
import '../styles/components/account-shell.css';

const MENU_ID = 'sf-account-menu';
const CONTENT_ID = 'sf-account-content';
const BRAND = 'Smart Fashion';

function sectionLabel(key) {
  return ACCOUNT_SECTIONS.find((s) => s.key === key)?.label ?? 'My account';
}

/**
 * @param {{ mount: HTMLElement, section?: string, title?: string,
 *           session: { email?: string }|null, signOut: () => Promise<void> }} options
 * @returns {null | { el: HTMLElement, content: HTMLElement, setTitle: (text: string) => void, setLoading: (label?: string) => void,
 *                    show: (...nodes: Array<Node|string|null>) => void, showError: (error?: unknown, opts?: { onRetry?: () => void }) => void,
 *                    focusHeading: () => void }}
 */
export function createAccountShell({ mount, section, title, session, signOut } = {}) {
  if (!mount) throw new Error('createAccountShell(): mount is required');

  // Private content is not drawn until the session is confirmed (PART 5.6).
  if (!session) {
    window.location.replace(loginRedirectUrl(window.location.pathname, window.location.search));
    return null;
  }

  const active = section || sectionForPath(window.location.pathname) || 'overview';
  const heading = h('h1', { class: 'c-account__title', tabindex: '-1' }, title || sectionLabel(active));

  // ---- sidebar
  const toggle = h(
    'button',
    { type: 'button', class: 'c-account__menu-toggle', 'aria-expanded': 'false', 'aria-controls': MENU_ID },
    [h('span', {}, 'Account menu: '), h('strong', {}, sectionLabel(active))],
  );

  const items = ACCOUNT_SECTIONS.map((s) =>
    h('li', { class: 'c-account__menu-item' }, [
      h(
        'a',
        { class: 'c-account__link', href: s.href, 'aria-current': s.key === active ? 'page' : undefined },
        s.label,
      ),
    ]),
  );

  const signOutButton = h('button', { type: 'button', class: 'c-account__link c-account__signout' }, 'Log out');
  items.push(h('li', { class: 'c-account__menu-item c-account__menu-item--last' }, [signOutButton]));

  const menu = h('ul', { class: 'c-account__menu', id: MENU_ID }, items);
  const nav = h('nav', { class: 'c-account__nav', 'aria-label': 'Account' }, [toggle, menu]);

  function setMenuOpen(open) {
    nav.dataset.open = open ? 'true' : 'false';
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  setMenuOpen(false);
  toggle.addEventListener('click', () => setMenuOpen(nav.dataset.open !== 'true'));
  nav.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && nav.dataset.open === 'true') {
      setMenuOpen(false);
      toggle.focus();
    }
  });

  let signingOut = false;
  signOutButton.addEventListener('click', async () => {
    if (signingOut) return;
    signingOut = true;
    signOutButton.disabled = true;
    try {
      await signOut();
      window.location.assign('/');
    } catch (error) {
      toast.fromError(error);
      signingOut = false;
      signOutButton.disabled = false;
    }
  });

  // ---- content area
  const content = h('section', { class: 'c-account__content', id: CONTENT_ID, 'aria-labelledby': 'sf-account-heading' });
  heading.id = 'sf-account-heading';

  const root = h('div', { class: 'c-account' }, [
    h('header', { class: 'c-account__head' }, [
      heading,
      session.email ? h('p', { class: 'c-account__who' }, `Signed in as ${session.email}`) : null,
    ]),
    h('div', { class: 'c-account__layout' }, [nav, content]),
  ]);
  mount.replaceChildren(root);

  function setTitle(text) {
    const value = String(text || '').trim();
    if (!value) return;
    heading.textContent = value;
    document.title = `${value} - ${BRAND}`;
  }

  function setLoading(label = 'Loading your information') {
    content.setAttribute('aria-busy', 'true');
    replaceContent(content, skeleton({ kind: 'text', lines: 5, label }));
  }

  function show(...nodes) {
    content.setAttribute('aria-busy', 'false');
    replaceContent(content, ...nodes);
  }

  function showError(error, { onRetry } = {}) {
    content.setAttribute('aria-busy', 'false');
    replaceContent(content, errorState({ error, onRetry }));
    announce('This section could not be loaded.', { politeness: 'assertive' });
  }

  function focusHeading() {
    heading.focus({ preventScroll: false });
  }

  return { el: root, content, setTitle, setLoading, show, showError, focusHeading };
}

// END OF FILE
