// @path: src/adapters/backend/supabase/auth.js
/**
 * AuthRepository for Supabase Auth (CONTRACTS section 5).
 *
 * Maps the raw Supabase session to the app's Session shape; the raw object never leaves this file.
 * Roles are NOT read from the token or the profile: `hasPermission` asks the database function
 * has_permission(), which also demands the second factor (aal2) for staff.
 */
import { getClient, setRemember } from './client.js';
import { toAppError, unwrap } from './errors.js';
import { getConfig } from '../../../config/index.js';
import { AppError } from '../../../core/errors.js';

/**
 * @param {any} raw  Supabase session or null
 * @returns {import('../../../repositories/types.js').Session|null}
 */
export function mapSession(raw) {
  if (!raw?.user) return null;
  const aal = readAal(raw.access_token);
  return {
    userId: raw.user.id,
    email: raw.user.email ?? '',
    emailConfirmed: Boolean(raw.user.email_confirmed_at),
    roles: [],
    aal,
  };
}

/** Reads the "aal" claim from the access token (display only; the server re-checks it). */
function readAal(token) {
  try {
    const part = String(token).split('.')[1];
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return json.aal === 'aal2' ? 'aal2' : 'aal1';
  } catch {
    return 'aal1';
  }
}

function callbackUrl(next) {
  const base = getConfig().siteUrl || window.location.origin;
  const url = new URL('/auth/callback', base);
  if (next) url.searchParams.set('next', next);
  return url.toString();
}

export function createAuthRepository() {
  return {
    /** @returns {Promise<{ needsEmailConfirmation: true }>} */
    async signUp({ email, password, fullName, captchaToken }) {
      const client = getClient();
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: callbackUrl(),
          captchaToken: captchaToken || undefined,
        },
      });
      if (error) throw toAppError(error);
      // Do not reveal whether the email already existed: the answer is always the same.
      void data;
      return { needsEmailConfirmation: true };
    },

    async signInWithPassword({ email, password, remember = true, captchaToken }) {
      setRemember(Boolean(remember));
      const client = getClient();
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken: captchaToken || undefined },
      });
      if (error) throw toAppError(error);
      const session = mapSession(data.session);
      if (!session) throw new AppError('AUTH_REQUIRED');
      return session;
    },

    async signInWithOAuth({ provider = 'google', next } = {}) {
      const client = getClient();
      const { error } = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo: callbackUrl(next) },
      });
      if (error) throw toAppError(error);
    },

    async signOut() {
      const { error } = await getClient().auth.signOut();
      if (error) throw toAppError(error);
    },

    async getSession() {
      const { data, error } = await getClient().auth.getSession();
      if (error) throw toAppError(error);
      return mapSession(data.session);
    },

    async refresh() {
      const { data, error } = await getClient().auth.refreshSession();
      if (error) throw toAppError(error);
      return mapSession(data.session);
    },

    async requestPasswordReset(email, captchaToken) {
      const base = getConfig().siteUrl || window.location.origin;
      const { error } = await getClient().auth.resetPasswordForEmail(email, {
        redirectTo: new URL('/reset-password', base).toString(),
        captchaToken: captchaToken || undefined,
      });
      // Never tell the caller whether the email exists. Only real transport problems surface.
      if (error && error.status !== 400 && error.status !== 422) throw toAppError(error);
    },

    async updatePassword(newPassword) {
      const { error } = await getClient().auth.updateUser({ password: newPassword });
      if (error) throw toAppError(error);
    },

    /**
     * @param {(session: import('../../../repositories/types.js').Session|null) => void} handler
     * @returns {() => void} unsubscribe
     */
    onAuthStateChange(handler) {
      const { data } = getClient().auth.onAuthStateChange((_event, session) => {
        handler(mapSession(session));
      });
      return () => data.subscription.unsubscribe();
    },

    async listMfaFactors() {
      const { data, error } = await getClient().auth.mfa.listFactors();
      if (error) throw toAppError(error);
      return (data?.totp ?? []).map((f) => ({ id: f.id, type: 'totp', status: f.status }));
    },

    /** Every TOTP factor of this person, verified or not (Phase 7: MFA enrolment screens). */
    async listAllMfaFactors() {
      const { data, error } = await getClient().auth.mfa.listFactors();
      if (error) throw toAppError(error);
      return (data?.all ?? data?.totp ?? [])
        .filter((f) => f.factor_type === undefined || f.factor_type === 'totp')
        .map((f) => ({ id: f.id, type: 'totp', status: f.status, name: f.friendly_name ?? '' }));
    },

    /**
     * Starts a TOTP enrolment. Old unfinished (unverified) factors are removed first so a retry works.
     * @returns {Promise<{ factorId: string, secret: string, uri: string, qrSvg: string }>}
     */
    async enrollTotp() {
      const client = getClient();
      const listed = await client.auth.mfa.listFactors();
      if (listed.error) throw toAppError(listed.error);
      for (const factor of listed.data?.all ?? []) {
        if (factor.status === 'unverified') {
          const removed = await client.auth.mfa.unenroll({ factorId: factor.id });
          if (removed.error) throw toAppError(removed.error);
        }
      }
      const { data, error } = await client.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `Authenticator ${Math.random().toString(36).slice(2, 6)}`,
      });
      if (error) throw toAppError(error);
      return { factorId: data.id, secret: data.totp.secret, uri: data.totp.uri, qrSvg: data.totp.qr_code };
    },

    /** Checks a 6-digit code. On success the session becomes aal2. @returns the new session */
    async verifyMfa(factorId, code) {
      const client = getClient();
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw toAppError(error);
      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw toAppError(sessionError);
      return mapSession(data.session);
    },

    async removeMfaFactor(factorId) {
      const { error } = await getClient().auth.mfa.unenroll({ factorId });
      if (error) throw toAppError(error);
    },

    /** Staff identity from the database (function admin_whoami). Not staff, or not aal2: { isStaff: false }. */
    async whoAmI() {
      const value = unwrap(await getClient().rpc('admin_whoami'));
      if (!value || value.is_staff !== true) return { isStaff: false, roleKey: null, displayName: '', permissions: [] };
      return {
        isStaff: true,
        roleKey: String(value.role_key ?? ''),
        displayName: String(value.display_name ?? ''),
        permissions: Array.isArray(value.permissions) ? value.permissions.map(String) : [],
      };
    },

    /** Asks the database. Never decides from the browser. */
    async hasPermission(permission) {
      const result = await getClient().rpc('has_permission', { p_permission: permission });
      return unwrap(result) === true;
    },
  };
}

// END OF FILE
