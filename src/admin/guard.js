// @path: src/admin/guard.js
/**
 * guard.js (PLAN_P7 015): runs first on every admin page (D12, D13, D31). Replaces bootstrap.initPage for /admin
 * (no storefront navbar, cart or wishlist). Pages call:
 *     const ctx = await initAdminPage({ access: 'staff' });   // 'public' | 'session' | 'staff'
 *     if (!ctx) return;                                       // null: the person is being sent elsewhere
 *   public   login page: only starts the backend and reads any session.
 *   session  signed in at any level (security and access-denied pages).
 *   staff    default: verified second factor + active staff + the permission this page needs (nav-config.js).
 * Returns { session, who } or null. Redirects with location.replace so Back does not return to a blocked page.
 * The browser check is for navigation only; the database refuses data to anyone who fails it.
 */
import { initSupabaseBackend } from '../adapters/backend/supabase/index.js';
import { renderSetupRequired } from '../components/setup-required.js';
import { assertConfig } from '../config/index.js';
import { EVENTS, on } from '../core/events.js';
import { hasRepos } from '../repositories/registry.js';
import { adminAccessService } from '../services/admin-access-service.js';
import { authService } from '../services/auth-service.js';
import { pageKeyFromPath } from './lib/breadcrumbs.js';
import { decideAccess, targetFor } from './lib/guard-state.js';
import { requiredPermissionsFor } from './lib/nav-config.js';

let watching = false;

function currentPath() {
  return location.pathname + location.search;
}

function go(url) {
  location.replace(url);
}

/** Shows a plain message in <main> (textContent only). */
export function showAdminProblem(message) {
  const main = document.getElementById('main') || document.body;
  const p = document.createElement('p');
  p.setAttribute('role', 'alert');
  p.textContent = message;
  main.replaceChildren(p);
}

function watchSignOut() {
  if (watching) return;
  watching = true;
  on(EVENTS.AUTH_CHANGED, (session) => {
    if (!session) go(targetFor({ action: 'sign_in' }, currentPath()));
  });
  window.addEventListener('pageshow', async (event) => {
    if (!event.persisted) return;
    try {
      if (!(await authService.restore())) go(targetFor({ action: 'sign_in' }, currentPath()));
    } catch {
      go(targetFor({ action: 'sign_in' }, currentPath()));
    }
  });
}

/**
 * @param {{ access?: 'public'|'session'|'staff' }} [options]
 * @returns {Promise<null | { session: object|null, who: object|null }>}
 */
export async function initAdminPage({ access = 'staff' } = {}) {
  const missing = assertConfig();
  if (missing.length) {
    renderSetupRequired(missing);
    return null;
  }
  if (!hasRepos()) initSupabaseBackend();

  let session;
  try {
    session = await authService.restore();
  } catch {
    showAdminProblem('We could not check your sign-in. Check your connection and reload the page.');
    return null;
  }
  if (access === 'public') return { session, who: null };

  if (!session) {
    go(targetFor({ action: 'sign_in' }, currentPath()));
    return null;
  }
  watchSignOut();
  if (access === 'session') return { session, who: null };

  try {
    let who = null;
    let verifiedFactors = 0;
    if (session.aal === 'aal2') who = await adminAccessService.whoAmI();
    else verifiedFactors = await adminAccessService.verifiedFactorCount();
    const decision = decideAccess({
      session,
      verifiedFactors,
      who,
      permission: requiredPermissionsFor(pageKeyFromPath(location.pathname)),
    });
    if (decision.action === 'allow') return { session, who };
    go(targetFor(decision, currentPath()));
    return null;
  } catch {
    showAdminProblem('We could not check your access. Reload the page; if it keeps happening, tell the store owner.');
    return null;
  }
}

// END OF FILE
