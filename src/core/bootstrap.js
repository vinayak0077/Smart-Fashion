/**
 * Page start-up (CONTRACTS section 7, PART 3.10). Every real page calls initPage() first.
 *
 *   check config -> "Setup required" screen if anything is missing (names only, never values)
 *   -> plug in the backend -> draw the navbar as "pending" -> authService.restore()
 *   -> redirect to /login?next= if the page is protected or a permission is missing
 *   -> hydrate cart and wishlist (guest -> account merge happens here, once)
 *   -> draw navbar and footer with the real state.
 *
 * DEPENDS ON files 040 and 041 (Batch 5): `mountNavbar(state)` in components/navbar.js and `mountFooter()` in
 * components/footer.js. Until they exist, a page that imports this file will not load.
 */
import { initSupabaseBackend } from '../adapters/backend/supabase/index.js';
import { mountFooter } from '../components/footer.js';
import { mountNavbar } from '../components/navbar.js';
import { renderSetupRequired } from '../components/setup-required.js';
import { assertConfig } from '../config/index.js';
import { hasRepos } from '../repositories/registry.js';
import { authService } from '../services/auth-service.js';
import { cartService } from '../services/cart-service.js';
import { wishlistService } from '../services/wishlist-service.js';
import { EVENTS, on } from './events.js';
import { buildLoginUrl } from './router.js';

let listening = false;
let pageshowAttached = false;

/** What the navbar needs, read fresh each time. */
function navbarState(session, auth = 'ready') {
  return { auth, session, cartCount: cartService.count(), wishlistCount: wishlistService.count() };
}

/** Redraws the navbar when the cart, wishlist or signed-in person changes (also in other tabs). */
function keepNavbarCurrent() {
  if (listening) return;
  listening = true;
  const redraw = () => mountNavbar(navbarState(authService.getSession()));
  on(EVENTS.CART_CHANGED, redraw);
  on(EVENTS.WISHLIST_CHANGED, redraw);
  on(EVENTS.AUTH_CHANGED, redraw);
}

/** After logout, the Back button must not show a cached private page; a signed-out tab on a private page leaves. */
function guardProtectedPage() {
  const leave = () => location.replace(buildLoginUrl());
  on(EVENTS.AUTH_CHANGED, (session) => {
    if (!session) leave();
  });
  if (pageshowAttached) return;
  pageshowAttached = true;
  window.addEventListener('pageshow', async (event) => {
    if (!event.persisted) return;
    try {
      if (!(await authService.restore())) leave();
    } catch {
      leave();
    }
  });
}

/**
 * @param {{ protect?: boolean, permission?: string|null, groups?: Array<'core'|'payments'|'captcha'> }} [options]
 * @returns {Promise<null | { session: object|null, cart: { merged: boolean, capped: boolean }, wishlist: { merged: boolean }, problems: string[] }>}
 *   null means the page must stop: the setup screen is showing, or the person is being sent to log in.
 *   `problems` lists parts that failed to load (the page can show a toast); the page itself still works.
 */
export async function initPage({ protect = false, permission = null, groups } = {}) {
  const missing = assertConfig(groups ? { groups } : undefined);
  if (missing.length) {
    renderSetupRequired(missing);
    return null;
  }

  if (!hasRepos()) initSupabaseBackend();

  mountNavbar({ auth: 'pending', session: null, cartCount: 0, wishlistCount: 0 });

  const session = await authService.restore();
  const denied = (protect && !session) || (permission && !(await authService.hasPermission(permission)));
  if (denied) {
    location.replace(buildLoginUrl());
    return null;
  }

  const problems = [];
  let cart = { merged: false, capped: false };
  let wishlist = { merged: false };
  try {
    cart = await cartService.hydrate(session);
  } catch {
    problems.push('cart');
  }
  try {
    wishlist = await wishlistService.hydrate(session);
  } catch {
    problems.push('wishlist');
  }

  keepNavbarCurrent();
  if (protect || permission) guardProtectedPage();
  mountNavbar(navbarState(session));
  mountFooter();
  return { session, cart, wishlist, problems };
}

// END OF FILE
