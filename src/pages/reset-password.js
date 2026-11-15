/**
 * Reset-password page entry (PLAN_P4 008): reached from the email link, which gives the browser a short recovery
 * session. With no session the link is invalid or old, and the page says so (it never pretends). After a real
 * password change the person is signed out and sent to log in (PART 5.3).
 */
import { initPage } from '../core/bootstrap.js';
import { h } from '../core/dom.js';
import { buildUrl } from '../core/router.js';
import { createNewPasswordForm } from '../components/auth-forms.js';
import { authService } from '../services/auth-service.js';
import '../styles/pages/auth.css';

function card(title, lead, children) {
  return h('section', { class: 'c-auth-card', 'aria-labelledby': 'auth-title' }, [
    h('h1', { class: 'c-auth-card__title', id: 'auth-title', tabindex: '-1' }, title),
    lead ? h('p', { class: 'c-auth-card__lead' }, lead) : null,
    ...children,
  ]);
}

async function start() {
  const state = await initPage();
  if (!state) return;
  const root = document.getElementById('auth-root');
  if (!root) return;

  if (!state.session) {
    root.replaceChildren(
      card('This link has expired', 'The password reset link is not valid any more. Links work once and only for a short time.', [
        h('div', { class: 'c-auth-actions' }, [h('a', { class: 'c-button c-button--primary', href: buildUrl('forgot-password') }, 'Get a new link')]),
      ]),
    );
    return;
  }

  const form = createNewPasswordForm({
    auth: authService,
    onDone: async () => {
      try {
        await authService.signOut(); // the recovery session ends; they log in with the new password
      } catch {
        /* the password IS changed; a failed sign-out must not hide that */
      }
      root.replaceChildren(
        card('Password changed', 'Your password has been updated. Log in with your new password.', [
          h('div', { class: 'c-auth-actions' }, [h('a', { class: 'c-button c-button--primary', href: buildUrl('login') }, 'Log in')]),
        ]),
      );
      root.querySelector('h1')?.focus();
    },
  });
  root.replaceChildren(card('Choose a new password', 'Use at least 8 characters, with a letter and a number.', [form.el]));
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'reset-password') {
  start();
}

// END OF FILE
