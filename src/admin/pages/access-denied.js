// @path: src/admin/pages/access-denied.js
/**
 * admin/access-denied (PLAN_P7 018): shown when a signed-in person is not staff or lacks the page's permission.
 * Never names the missing permission. Offers: back to the dashboard (if staff), sign out, storefront.
 */
import { h } from '../../core/dom.js';
import { authService } from '../../services/auth-service.js';
import { initAdminPage } from '../guard.js';
import { deniedMessage } from '../lib/guard-state.js';

async function start() {
  const ctx = await initAdminPage({ access: 'session' });
  if (!ctx) return;
  const reason = new URLSearchParams(location.search).get('reason');
  const signOut = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Sign out');
  signOut.addEventListener('click', async () => {
    signOut.disabled = true;
    try {
      await authService.signOut();
    } finally {
      location.replace('/admin/login.html');
    }
  });
  document.title = 'Access denied - Smart Fashion admin';
  document.getElementById('main').replaceChildren(
    h('h1', {}, 'Access denied'),
    h('p', { role: 'alert' }, deniedMessage(reason)),
    h('p', {}, [h('a', { href: '/admin/index.html' }, 'Go to the dashboard'), ' · ', h('a', { href: '/' }, 'Go to the shop')]),
    h('p', {}, [signOut]),
  );
  document.getElementById('main').focus();
}

start();

// END OF FILE
