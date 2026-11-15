/**
 * Auth page entry (PLAN_P4 007): ONE template serves /login, /signup and /forgot-password; the path picks the mode.
 * Honors ?next= (same-site paths only, router.js safeNextPath). A signed-in visitor gets "continue" or "log out"
 * instead of the forms. After a real sign-in the cart and wishlist are merged here (cartService.hydrate), and a
 * one-time notice shows if quantities were lowered to stock.
 */
import { initPage } from '../core/bootstrap.js';
import { h } from '../core/dom.js';
import { buildUrl, getCurrentRoute, getQuery, safeNextPath } from '../core/router.js';
import { toast } from '../components/toast.js';
import { createCheckInbox, createForgotForm, createGoogleButton, createLoginForm, createSignupForm } from '../components/auth-forms.js';
import { authService } from '../services/auth-service.js';
import { cartService } from '../services/cart-service.js';
import { wishlistService } from '../services/wishlist-service.js';
import '../styles/pages/auth.css';

const MODES = {
  login: { title: 'Log in', lead: 'Welcome back. Log in to see your cart, wishlist and orders.' },
  signup: { title: 'Create your account', lead: 'Save your wishlist, check out faster and follow your orders.' },
  'forgot-password': { title: 'Reset your password', lead: 'Enter your email and we will send you a link to choose a new password.' },
};
const FALLBACK_AFTER_LOGIN = '/account';
const NOTICE_MS = 2500;

function currentMode() {
  const name = getCurrentRoute()?.route.name;
  return Object.hasOwn(MODES, name) ? name : 'login';
}

function card(title, lead, children) {
  return h('section', { class: 'c-auth-card', 'aria-labelledby': 'auth-title' }, [
    h('h1', { class: 'c-auth-card__title', id: 'auth-title', tabindex: '-1' }, title),
    lead ? h('p', { class: 'c-auth-card__lead' }, lead) : null,
    ...children,
  ]);
}

/** Merge the guest cart and wishlist into the account right after a real sign-in, then go on. */
async function afterSignIn(session, destination) {
  let capped = false;
  try {
    capped = (await cartService.hydrate(session)).capped;
  } catch {
    toast.warning('We could not load your saved cart. It will load on the next page.');
  }
  try {
    await wishlistService.hydrate(session);
  } catch {
    toast.warning('We could not load your wishlist. It will load on the next page.');
  }
  if (capped) {
    toast.info('Some quantities in your cart were lowered to what is in stock.');
    await new Promise((resolve) => setTimeout(resolve, NOTICE_MS));
  }
  location.assign(destination);
}

function signedInCard(session, destination) {
  const out = h('button', { class: 'c-button c-button--secondary', type: 'button' }, 'Log out');
  out.addEventListener('click', async () => {
    out.disabled = true;
    try {
      await authService.signOut();
      location.assign(buildUrl('login'));
    } catch {
      toast.error('We could not log you out. Please try again.');
      out.disabled = false;
    }
  });
  return card('You are signed in', `Signed in as ${session.email}.`, [
    h('div', { class: 'c-auth-actions' }, [h('a', { class: 'c-button c-button--primary', href: destination }, 'Continue'), out]),
  ]);
}

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const root = document.getElementById('auth-root');
  if (!root) return;

  const mode = currentMode();
  const rawNext = getQuery().get('next');
  const nextParam = rawNext ? safeNextPath(rawNext, '') : '';
  const destination = safeNextPath(rawNext, FALLBACK_AFTER_LOGIN);
  const info = MODES[mode];
  document.title = `${info.title} - Smart Fashion`;

  if (state.session) {
    root.replaceChildren(signedInCard(state.session, destination));
    return;
  }

  const link = (name) => buildUrl(name, {}, { next: nextParam });
  const tabs = h('nav', { class: 'c-auth-tabs', 'aria-label': 'Account options' }, [
    h('a', { class: 'c-auth-tab', href: link('login'), 'aria-current': mode === 'login' ? 'page' : undefined }, 'Log in'),
    h('a', { class: 'c-auth-tab', href: link('signup'), 'aria-current': mode === 'signup' ? 'page' : undefined }, 'Sign up'),
  ]);
  const divider = h('p', { class: 'c-auth-divider' }, 'or');
  const google = createGoogleButton({ auth: authService, next: destination });

  let view;
  if (mode === 'login') {
    const form = createLoginForm({ auth: authService, forgotHref: link('forgot-password'), onSignedIn: (session) => afterSignIn(session, destination) });
    view = card(info.title, info.lead, [tabs, form.el, divider, google.el]);
  } else if (mode === 'signup') {
    const form = createSignupForm({
      auth: authService,
      onSignedUp: ({ email, resend }) => {
        form.destroy();
        const inbox = createCheckInbox({ email, onResend: resend, changeHref: link('signup') });
        root.replaceChildren(card('Almost there', null, [inbox.el]));
        inbox.focus();
      },
    });
    view = card(info.title, info.lead, [tabs, form.el, divider, google.el]);
  } else {
    const form = createForgotForm({ auth: authService });
    view = card(info.title, info.lead, [form.el, h('p', { class: 'c-auth-card__foot' }, [h('a', { class: 'c-auth-link', href: link('login') }, 'Back to log in')])]);
  }
  root.replaceChildren(view);
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'auth') {
  start();
}

// END OF FILE
