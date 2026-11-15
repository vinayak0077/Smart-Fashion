// @path: src/admin/pages/login.js
/**
 * admin/login (PLAN_P7 016): staff sign-in, then the 6-digit authenticator code (D12: MFA is mandatory).
 * Flow: email + password -> (no factor yet) /admin/security.html to enrol | (has factor) code step -> next page.
 * ?step=mfa opens the code step directly (the guard sends people here when their session is not verified yet).
 * No CAPTCHA yet: if Supabase Auth has CAPTCHA turned on for sign-in, the sign-in fails until captcha.js is wired in
 * (see DECISIONS_LOG P7-02). Never says whether an email belongs to a staff account.
 */
import { h } from '../../core/dom.js';
import { safeNextPath } from '../../core/router.js';
import { adminAccessService } from '../../services/admin-access-service.js';
import { authService } from '../../services/auth-service.js';
import { initAdminPage } from '../guard.js';
import { targetFor } from '../lib/guard-state.js';

const HOME = '/admin/index.html';

function nextPath() {
  return safeNextPath(new URLSearchParams(location.search).get('next'), HOME);
}

function field(id, label, props) {
  const input = h('input', { id, name: id, class: 'c-input', required: true, ...props });
  const error = h('p', { class: 'c-field__error', id: `${id}-error`, role: 'alert' });
  return { el: h('div', { class: 'c-field' }, [h('label', { for: id }, label), input, error]), input, error };
}

function message(text) {
  return h('p', { role: 'alert' }, text);
}

/** After a correct password: decide where this person goes next. */
async function route(session) {
  const next = nextPath();
  if (session.aal === 'aal2') {
    const who = await adminAccessService.whoAmI();
    location.replace(who.isStaff ? next : targetFor({ action: 'denied', reason: 'not_staff' }));
    return;
  }
  const factors = await adminAccessService.listFactors();
  const verified = factors.filter((f) => f.status === 'verified');
  if (verified.length === 0) {
    location.replace(targetFor({ action: 'enrol_mfa' }, next));
    return;
  }
  showCodeStep(verified[0].id);
}

function showPasswordStep(main) {
  const email = field('email', 'Email', { type: 'email', autocomplete: 'username', inputmode: 'email' });
  const password = field('password', 'Password', { type: 'password', autocomplete: 'current-password' });
  const status = message('');
  const button = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Continue');
  const form = h('form', { novalidate: true }, [email.el, password.el, status, h('div', {}, [button])]);
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    status.textContent = '';
    busy = true;
    button.disabled = true;
    try {
      const session = await authService.signIn({ email: email.input.value, password: password.input.value, remember: false });
      await route(session);
    } catch (error) {
      status.textContent = error?.code === 'VALIDATION_FAILED' ? error.message : 'We could not sign you in. Check your email and password and try again.';
    } finally {
      busy = false;
      button.disabled = false;
    }
  });
  main.replaceChildren(h('h1', {}, 'Staff sign in'), h('p', {}, 'Smart Fashion admin. Staff accounts only.'), form);
  email.input.focus();
}

function showCodeStep(factorId) {
  const main = document.getElementById('main');
  const code = field('code', 'Code from your authenticator app', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '7' });
  const status = message('');
  const button = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Verify and open the admin');
  const form = h('form', { novalidate: true }, [code.el, status, h('div', {}, [button])]);
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    status.textContent = '';
    busy = true;
    button.disabled = true;
    try {
      await adminAccessService.verify(factorId, code.input.value);
      await route(authService.getSession());
    } catch (error) {
      status.textContent = error?.message || 'That code did not work. Wait for a new code and try again.';
      busy = false;
      button.disabled = false;
      code.input.focus();
    }
  });
  main.replaceChildren(h('h1', {}, 'Enter your code'), h('p', {}, 'Open your authenticator app and type the 6-digit code for Smart Fashion.'), form);
  code.input.focus();
}

async function start() {
  const ctx = await initAdminPage({ access: 'public' });
  if (!ctx) return;
  const main = document.getElementById('main');
  if (!ctx.session) {
    showPasswordStep(main);
    return;
  }
  try {
    await route(ctx.session);
  } catch {
    main.replaceChildren(message('We could not continue. Reload the page and sign in again.'));
  }
}

start();

// END OF FILE
