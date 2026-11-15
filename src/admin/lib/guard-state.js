// @path: src/admin/lib/guard-state.js
/**
 * guard-state.js (PLAN_P7 011): the one decision every admin page makes before it shows anything (D12, D13).
 * Pure. The browser decision is only for sending people to the right screen; the database still refuses data
 * to anyone who is not staff with a verified second factor (has_permission needs aal2).
 *
 * Inputs
 *   session          { userId, aal } from authService, or null
 *   verifiedFactors  how many verified TOTP factors this person has (only needed when aal is not aal2)
 *   who              result of adminAccessService.whoAmI() (only available at aal2), or null
 *   permission       null (any staff) or an array of permissions (any of)
 * Result: { action, reason? } where action is one of
 *   'allow' | 'sign_in' | 'enrol_mfa' | 'verify_mfa' | 'denied'
 */
import { hasAny } from './nav-config.js';

export const ACTIONS = ['allow', 'sign_in', 'enrol_mfa', 'verify_mfa', 'denied'];
export const DENIED_REASONS = ['not_staff', 'missing_permission'];

export function decideAccess({ session, verifiedFactors = 0, who = null, permission = null } = {}) {
  if (!session) return { action: 'sign_in' };
  if (session.aal !== 'aal2') {
    return { action: verifiedFactors > 0 ? 'verify_mfa' : 'enrol_mfa' };
  }
  if (!who || who.isStaff !== true) return { action: 'denied', reason: 'not_staff' };
  if (!hasAny(who.permissions, permission)) return { action: 'denied', reason: 'missing_permission' };
  return { action: 'allow' };
}

/** Where each non-allow action sends the browser. `next` is the page the person wanted (a same-site path). */
export function targetFor(decision, next = '') {
  const suffix = next ? `?next=${encodeURIComponent(next)}` : '';
  switch (decision.action) {
    case 'sign_in':
      return `/admin/login.html${suffix}`;
    case 'verify_mfa':
      return `/admin/login.html?step=mfa${next ? `&next=${encodeURIComponent(next)}` : ''}`;
    case 'enrol_mfa':
      return `/admin/security.html${suffix}`;
    case 'denied':
      return `/admin/access-denied.html?reason=${decision.reason === 'missing_permission' ? 'missing_permission' : 'not_staff'}`;
    default:
      return null;
  }
}

/** Plain words for the access-denied page. Never says which permission is missing. */
export function deniedMessage(reason) {
  if (reason === 'missing_permission') return 'Your role does not include this part of the admin. Ask the store owner if you need access.';
  return 'This account is not set up as staff. If you should have access, ask the store owner to add you.';
}

// END OF FILE
