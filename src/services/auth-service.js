/**
 * authService (CONTRACTS section 4).
 *
 * The only way pages learn who is signed in. Pages never see the raw Supabase session: the
 * repository maps it to { userId, email, emailConfirmed, roles, aal }.
 * The session is kept in memory here; "restore()" is called once per page load by bootstrap.
 * 'auth:changed' is emitted ONLY when the signed-in person really changes (not on every token refresh).
 */
import { AppError } from '../core/errors.js';
import { EVENTS, emit, on } from '../core/events.js';
import { safeNextPath } from '../core/router.js';
import { isBlank, isEmail, passwordStrength } from '../core/validate.js';
import { getRepos } from '../repositories/registry.js';

/** @type {import('../repositories/types.js').Session|null} */
let session = null;
let stopWatching = null;

function sameSession(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.userId === b.userId && a.aal === b.aal && a.emailConfirmed === b.emailConfirmed;
}

/** Stores the new session and tells the rest of the app if the person changed. */
function setSession(next) {
  const changed = !sameSession(session, next);
  session = next;
  if (changed) emit(EVENTS.AUTH_CHANGED, session);
  return session;
}

/** Listens once for sign-outs and token changes that happen outside this page (other tabs, expiry). */
function startWatching() {
  if (stopWatching) return;
  stopWatching = getRepos().auth.onAuthStateChange((next) => {
    setSession(next);
  });
}

function checkEmail(email) {
  if (!isEmail(email)) throw new AppError('VALIDATION_FAILED', 'Enter a valid email address.', { field: 'email' });
}

export const authService = {
  /** @returns {Promise<{ needsEmailConfirmation: true }>} */
  async signUp({ email, password, fullName, captchaToken } = {}) {
    checkEmail(email);
    if (isBlank(fullName)) throw new AppError('VALIDATION_FAILED', 'Enter your full name.', { field: 'fullName' });
    if (!passwordStrength(password).ok) {
      throw new AppError('VALIDATION_FAILED', 'Choose a stronger password.', { field: 'password' });
    }
    return getRepos().auth.signUp({ email: String(email).trim(), password, fullName: String(fullName).trim(), captchaToken });
  },

  /** @returns {Promise<import('../repositories/types.js').Session>} */
  async signIn({ email, password, remember = true, captchaToken } = {}) {
    checkEmail(email);
    if (isBlank(password)) throw new AppError('VALIDATION_FAILED', 'Enter your password.', { field: 'password' });
    const next = await getRepos().auth.signInWithPassword({
      email: String(email).trim(),
      password,
      remember: Boolean(remember),
      captchaToken,
    });
    startWatching();
    return setSession(next);
  },

  /** Redirects the browser to Google; the person comes back through /auth/callback. */
  async signInWithGoogle({ next } = {}) {
    await getRepos().auth.signInWithOAuth({ provider: 'google', next: next ? safeNextPath(next) : undefined });
  },

  async signOut() {
    await getRepos().auth.signOut();
    setSession(null);
  },

  /** Called once per page load. @returns {Promise<import('../repositories/types.js').Session|null>} */
  async restore() {
    const found = await getRepos().auth.getSession();
    startWatching();
    return setSession(found);
  },

  /** Always looks successful for a well-formed email (no account enumeration). */
  async resetPasswordRequest(email, captchaToken) {
    checkEmail(email);
    await getRepos().auth.requestPasswordReset(String(email).trim(), captchaToken);
  },

  async updatePassword(newPassword) {
    if (!passwordStrength(newPassword).ok) {
      throw new AppError('VALIDATION_FAILED', 'Choose a stronger password.', { field: 'password' });
    }
    await getRepos().auth.updatePassword(newPassword);
  },

  /** Sync, from memory. */
  getSession() {
    return session;
  },

  /** Sync. Roles come from the session; the database still decides every real permission. */
  hasRole(role) {
    return Boolean(session?.roles?.includes(role));
  },

  /** Asks the database (has_permission). False when signed out or when the answer cannot be had. */
  async hasPermission(permission) {
    if (!session || typeof permission !== 'string' || !permission) return false;
    try {
      return (await getRepos().auth.hasPermission(permission)) === true;
    } catch {
      return false;
    }
  },

  /** @returns {() => void} unsubscribe */
  onChange(handler) {
    return on(EVENTS.AUTH_CHANGED, handler);
  },
};

/** Tests only: forget the in-memory session and the watcher. */
export function resetAuthServiceForTests() {
  if (stopWatching) stopWatching();
  stopWatching = null;
  session = null;
}

// END OF FILE
