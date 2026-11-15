/**
 * Auth-callback page entry (PLAN_P4 009): Google sign-in and email-confirmation links come back here.
 * The Supabase client finishes the exchange while initPage() restores the session. A session means success (then we
 * go to a same-site ?next=); no session or an error in the address means failure, shown in plain words (the raw
 * error text from the address is never displayed). initPage() also merges the guest cart and wishlist.
 */
import { initPage } from '../core/bootstrap.js';
import { h } from '../core/dom.js';
import { buildUrl, getQuery, safeNextPath } from '../core/router.js';
import { toast } from '../components/toast.js';
import '../styles/pages/auth.css';

const FALLBACK = '/account';
const NOTICE_MS = 2500;

function card(title, lead, children = []) {
  return h('section', { class: 'c-auth-card', 'aria-labelledby': 'auth-title' }, [
    h('h1', { class: 'c-auth-card__title', id: 'auth-title', tabindex: '-1' }, title),
    lead ? h('p', { class: 'c-auth-card__lead', role: 'status' }, lead) : null,
    ...children,
  ]);
}

function addressHasError() {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const query = getQuery();
  return ['error', 'error_code', 'error_description'].some((key) => hash.has(key) || query.has(key));
}

async function start() {
  const root = document.getElementById('auth-root');
  if (root) root.replaceChildren(card('Signing you in', 'Please wait a moment\u2026'));

  const state = await initPage();
  if (!state || !root) return;

  if (state.session && !addressHasError()) {
    root.replaceChildren(card('You are signed in', 'Taking you to your page\u2026'));
    if (state.cart?.capped) {
      toast.info('Some quantities in your cart were lowered to what is in stock.');
      await new Promise((resolve) => setTimeout(resolve, NOTICE_MS));
    }
    location.replace(safeNextPath(getQuery().get('next'), FALLBACK));
    return;
  }

  root.replaceChildren(
    card('We could not finish signing you in', 'The link may have expired or been opened in a different browser. If you were confirming your email, try logging in.', [
      h('div', { class: 'c-auth-actions' }, [
        h('a', { class: 'c-button c-button--primary', href: buildUrl('login') }, 'Go to log in'),
        h('a', { class: 'c-button c-button--secondary', href: buildUrl('signup') }, 'Create an account'),
      ]),
    ]),
  );
  root.querySelector('h1')?.focus();
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'auth-callback') {
  start();
}

// END OF FILE
