/**
 * navbar.js (PLAN_P2 file 040): the shared navbar (D27). Three zones: menu button (left), logo (exact centre),
 * search / wishlist / cart / account (right). Menu items come from contentService.getNavigation (admin-managed).
 * Variants (PART 3.9): c-nav--over-hero, c-nav--solid, c-nav--scrolled, c-nav--menu-open, switched with
 * IntersectionObserver (no scroll listener). Pages without a hero element always start solid.
 *
 * Page contract (bootstrap.js): mountNavbar({ auth: 'pending', ... }) first, then mountNavbar({ auth: 'ready', session, cartCount, wishlistCount }).
 * bootstrap.js calls it again on every cart, wishlist and auth change, so this file does not listen to events itself.
 * Calling it again updates the same navbar; it is never built twice. Mount point: <header data-mount="navbar">.
 * A page with a hero marks it with the attribute data-nav-hero.
 */
import { h } from '../core/dom.js';
import { buildPath } from '../core/router.js';
import { contentService } from '../services/content-service.js';
import { createDrawer } from './drawer.js';
import { icon } from './icons.js';
import { openModal } from './modal.js';
import '../styles/components/basics.css';
import '../styles/components/navbar.css';

const DEFAULT_BRAND = 'Smart Fashion';
const DEFAULT_MENU_KEY = 'main'; // project convention: the header menu is the navigation_menus row with key 'main' (DECISIONS_LOG P2-22)

let nav = null;

/** @param {number} n @returns {string} */
function badgeText(n) {
  return n > 99 ? '99+' : String(n);
}

/** The adapter returns a tree of { id, label, link_url, open_in_new, children }. Items without a label are skipped. */
function normalizeItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => ({
      label: String(item?.label ?? '').trim(),
      url: String(item?.link_url ?? '').trim(),
      newTab: item?.open_in_new === true,
      children: normalizeItems(item?.children),
    }))
    .filter((item) => item.label && (item.url || item.children.length));
}

function isCurrent(url) {
  try {
    const target = new URL(url, location.origin);
    return target.origin === location.origin && target.pathname === location.pathname;
  } catch {
    return false;
  }
}

function menuLink(item) {
  const props = { class: 'c-nav-menu__link', href: item.url };
  if (item.newTab) {
    props.target = '_blank';
    props.rel = 'noopener noreferrer';
  }
  if (isCurrent(item.url)) props['aria-current'] = 'page';
  return h('a', props, item.label);
}

function buildMenuList(items, level = 0) {
  return h(
    'ul',
    { class: `c-nav-menu__list c-nav-menu__list--level-${level}` },
    items.map((item) =>
      h('li', { class: 'c-nav-menu__item' }, [
        item.url ? menuLink(item) : h('span', { class: 'c-nav-menu__heading' }, item.label),
        item.children.length ? buildMenuList(item.children, level + 1) : null,
      ]),
    ),
  );
}

function iconLink({ href, name, label, className = '' }) {
  const badge = h('span', { class: 'c-nav__badge', hidden: true });
  const link = h('a', { class: `c-nav__icon-link ${className}`.trim(), href, 'aria-label': label }, [icon(name), badge]);
  return { link, badge };
}

function updateBadge(entry, count, noun) {
  const n = Number.isSafeInteger(count) && count > 0 ? count : 0;
  entry.badge.hidden = n === 0;
  entry.badge.textContent = n ? badgeText(n) : '';
  entry.link.setAttribute('aria-label', n ? `${noun}, ${n} ${n === 1 ? 'item' : 'items'}` : noun);
}

function openSearch() {
  const input = h('input', {
    class: 'c-field__control',
    type: 'search',
    name: 'q',
    id: 'sf-nav-search',
    required: true,
    autocomplete: 'off',
    enterkeyhint: 'search',
  });
  const form = h('form', { class: 'c-nav-search', action: buildPath('search'), method: 'get', role: 'search' }, [
    h('label', { class: 'c-field__label', for: 'sf-nav-search' }, 'Search products'),
    input,
    h('button', { class: 'c-button c-button--primary', type: 'submit' }, 'Search'),
  ]);
  openModal({ title: 'Search', content: form, size: 'sm' });
}

function build(options) {
  const brandName = options.brandName ?? DEFAULT_BRAND;
  const menuKey = options.menuKey ?? DEFAULT_MENU_KEY;

  const menuButton = h(
    'button',
    { class: 'c-nav__menu-button', type: 'button', 'aria-label': 'Open menu', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
    [icon('menu'), h('span', { class: 'c-nav__menu-text' }, 'Menu')],
  );
  const logo = h('a', { class: 'c-nav__logo', href: buildPath('home') }, brandName);

  const search = h('button', { class: 'c-nav__icon-link c-nav__search', type: 'button', 'aria-label': 'Search' }, [icon('search')]);
  const wishlist = iconLink({ href: buildPath('wishlist'), name: 'heart', label: 'Wishlist', className: 'c-nav__wishlist' });
  const cart = iconLink({ href: buildPath('cart'), name: 'bag', label: 'Cart', className: 'c-nav__cart' });
  const account = h('div', { class: 'c-nav__account' });

  const left = h('div', { class: 'c-nav__zone c-nav__zone--left' }, [menuButton]);
  const centre = h('div', { class: 'c-nav__zone c-nav__zone--centre' }, [logo]);
  const right = h('div', { class: 'c-nav__zone c-nav__zone--right' }, [search, wishlist.link, cart.link, account]);
  const bar = h('div', { class: 'c-nav__bar' }, [left, centre, right]);

  const root = h('div', { class: 'c-nav c-nav--solid' }, [bar]);
  const sentinel = h('div', { class: 'c-nav-sentinel', 'aria-hidden': 'true' });

  const menuBody = h('div', { class: 'c-nav-menu' });
  const drawer = createDrawer({
    id: 'sf-menu-drawer',
    label: 'Menu',
    side: 'left',
    content: menuBody,
    onOpen: () => {
      menuButton.setAttribute('aria-expanded', 'true');
      nav.menuOpen = true;
      applyVariant();
      loadMenu();
    },
    onClose: () => {
      menuButton.setAttribute('aria-expanded', 'false');
      nav.menuOpen = false;
      applyVariant();
    },
  });
  menuButton.setAttribute('aria-controls', 'sf-menu-drawer');
  menuButton.addEventListener('click', () => (drawer.isOpen() ? drawer.close() : drawer.open()));
  search.addEventListener('click', openSearch);

  return {
    options,
    menuKey,
    root,
    sentinel,
    menuBody,
    drawer,
    badges: { cart, wishlist },
    account,
    header: null,
    menuItems: [],
    heroEl: null,
    heroVisible: false,
    scrolled: false,
    menuOpen: false,
    menuState: 'idle', // idle | loading | ready | error
    observers: [],
    auth: 'pending',
    session: null,
  };
}

function applyVariant() {
  const n = nav;
  const overHero = Boolean(n.heroEl) && n.heroVisible && !n.menuOpen;
  n.root.classList.toggle('c-nav--over-hero', overHero);
  n.root.classList.toggle('c-nav--solid', !overHero);
  n.root.classList.toggle('c-nav--scrolled', n.scrolled || (Boolean(n.heroEl) && !n.heroVisible));
  n.root.classList.toggle('c-nav--menu-open', n.menuOpen);
  n.header.classList.toggle('c-nav-host--over-hero', Boolean(n.heroEl));
}

function watchPosition() {
  nav.observers.forEach((o) => o.disconnect());
  nav.observers = [];
  if (typeof IntersectionObserver === 'undefined') return;
  const top = new IntersectionObserver(([entry]) => {
    nav.scrolled = !entry.isIntersecting;
    applyVariant();
  });
  top.observe(nav.sentinel);
  nav.observers.push(top);
  nav.heroEl = nav.options.hero ?? document.querySelector('[data-nav-hero]');
  if (nav.heroEl) {
    nav.heroVisible = true; // assume visible until the observer reports, so the first paint is transparent
    const hero = new IntersectionObserver(([entry]) => {
      nav.heroVisible = entry.isIntersecting;
      applyVariant();
    });
    hero.observe(nav.heroEl);
    nav.observers.push(hero);
  }
  applyVariant();
}

function renderAccount() {
  const slot = nav.account;
  slot.replaceChildren();
  if (nav.auth === 'pending') {
    slot.setAttribute('aria-busy', 'true');
    slot.append(h('span', { class: 'c-nav__account-pending c-skeleton', 'aria-hidden': 'true' }));
    return;
  }
  slot.removeAttribute('aria-busy');
  if (nav.session) {
    slot.append(
      h('a', { class: 'c-nav__icon-link', href: buildPath('account'), 'aria-label': 'Account' }, [icon('user')]),
    );
  } else {
    slot.append(
      h('a', { class: 'c-nav__text-link c-nav__login', href: buildPath('login') }, [
        icon('user'),
        h('span', { class: 'c-nav__login-text' }, 'Log in'),
      ]),
      h('a', { class: 'c-nav__text-link c-nav__signup', href: buildPath('signup') }, 'Sign up'),
    );
  }
}

function renderMenu(items) {
  const body = nav.menuBody;
  body.replaceChildren();
  if (nav.menuState === 'loading') {
    body.append(h('p', { class: 'c-state__message', role: 'status' }, 'Loading menu…'));
  } else if (nav.menuState === 'error') {
    const retry = h('button', { class: 'c-button c-button--secondary', type: 'button' }, 'Try again');
    retry.addEventListener('click', () => loadMenu(true));
    body.append(h('p', { class: 'c-state__message', role: 'alert' }, 'The menu could not be loaded.'), retry);
  } else if (items?.length) {
    body.append(h('nav', { 'aria-label': 'Main menu' }, [buildMenuList(items)]));
  } else {
    body.append(h('p', { class: 'c-state__message' }, 'No menu items yet.'));
  }
  // account links are always available inside the drawer (small screens hide some bar icons)
  const extras = [
    h('a', { class: 'c-nav-menu__link', href: buildPath('wishlist') }, 'Wishlist'),
    nav.session
      ? h('a', { class: 'c-nav-menu__link', href: buildPath('account') }, 'My account')
      : h('a', { class: 'c-nav-menu__link', href: buildPath('login') }, 'Log in'),
  ];
  if (!nav.session && nav.auth !== 'pending') extras.push(h('a', { class: 'c-nav-menu__link', href: buildPath('signup') }, 'Sign up'));
  body.append(
    h('nav', { class: 'c-nav-menu__account', 'aria-label': 'Account' }, [
      h(
        'ul',
        { class: 'c-nav-menu__list' },
        extras.map((link) => h('li', { class: 'c-nav-menu__item' }, [link])),
      ),
    ]),
  );
}

async function loadMenu(force = false) {
  if (nav.menuState === 'loading' || (nav.menuState === 'ready' && !force)) return;
  nav.menuState = 'loading';
  renderMenu();
  try {
    const tree = await contentService.getNavigation(nav.menuKey);
    nav.menuItems = normalizeItems(tree);
    nav.menuState = 'ready';
  } catch {
    nav.menuState = 'error';
  }
  renderMenu(nav.menuItems);
}

function findHost(options) {
  const host = options.mount ?? document.querySelector('[data-mount="navbar"]');
  if (!host) throw new Error('mountNavbar(): this page has no <header data-mount="navbar">');
  return host;
}

/**
 * @param {{ auth?: 'pending', session?: object|null, cartCount?: number, wishlistCount?: number,
 *           mount?: HTMLElement, hero?: HTMLElement, brandName?: string, menuKey?: string }} [options]
 * @returns {{ el: HTMLElement }}
 */
export function mountNavbar(options = {}) {
  if (!nav) {
    nav = build(options);
    nav.header = findHost(options);
    nav.header.classList.add('c-nav-host');
    nav.header.replaceChildren(nav.root);
    nav.header.before(nav.sentinel);
    watchPosition();
    renderAccount();
  }

  if (options.auth === 'pending') {
    nav.auth = 'pending';
  } else if ('session' in options) {
    nav.auth = 'ready';
    nav.session = options.session ?? null;
  }
  renderAccount();
  if (nav.menuState === 'ready' || nav.menuState === 'error') renderMenu(nav.menuItems);

  if ('cartCount' in options) updateBadge(nav.badges.cart, options.cartCount, 'Cart');
  if ('wishlistCount' in options) updateBadge(nav.badges.wishlist, options.wishlistCount, 'Wishlist');
  return { el: nav.root };
}

/** Tests only: forget the mounted navbar. */
export function resetNavbarForTests() {
  if (!nav) return;
  nav.observers.forEach((o) => o.disconnect());
  nav.drawer.destroy();
  nav.sentinel.remove();
  nav.header?.classList.remove('c-nav-host', 'c-nav-host--over-hero');
  nav.root.remove();
  nav = null;
}

// END OF FILE
