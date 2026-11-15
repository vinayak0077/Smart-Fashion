// @path: src/services/admin-access-service.js
/**
 * adminAccessService (PLAN_P7 014): who is the signed-in staff member, and the MFA (TOTP) steps.
 * Pages call this, never Supabase. The database decides; this service only asks and checks input shape.
 *   whoAmI()                 -> { isStaff, roleKey, displayName, permissions[] }  (only filled in for a verified, active staff session)
 *   listFactors()            -> [{ id, type, status, name }]
 *   verifiedFactorCount()    -> number
 *   startEnrol()             -> { factorId, secret, uri, qrSvg }
 *   verify(factorId, code)   -> session (aal2 after a correct 6-digit code)
 *   removeFactor(factorId)   -> void (refuses to remove the last verified factor)
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { authService } from './auth-service.js';

export const CODE_PATTERN = /^\d{6}$/;

/** Authenticator apps show "123 456"; accept spaces. */
export function cleanCode(value) {
  return String(value ?? '').replace(/\s+/g, '');
}

export const adminAccessService = {
  async whoAmI() {
    if (!authService.getSession()) return { isStaff: false, roleKey: null, displayName: '', permissions: [] };
    return getRepos().auth.whoAmI();
  },

  async listFactors() {
    return getRepos().auth.listAllMfaFactors();
  },

  async verifiedFactorCount() {
    const factors = await getRepos().auth.listAllMfaFactors();
    return factors.filter((f) => f.status === 'verified').length;
  },

  async startEnrol() {
    return getRepos().auth.enrollTotp();
  },

  /** @returns {Promise<object>} the refreshed session (aal2) */
  async verify(factorId, code) {
    const clean = cleanCode(code);
    if (!factorId) throw new AppError('VALIDATION_FAILED', 'Start again: no authenticator is being set up.', { field: 'factorId' });
    if (!CODE_PATTERN.test(clean)) throw new AppError('VALIDATION_FAILED', 'Enter the 6-digit code from your authenticator app.', { field: 'code' });
    await getRepos().auth.verifyMfa(factorId, clean);
    return authService.restore();
  },

  async removeFactor(factorId) {
    const factors = await getRepos().auth.listAllMfaFactors();
    const target = factors.find((f) => f.id === factorId);
    if (!target) throw new AppError('NOT_FOUND', 'That authenticator was not found.');
    const verified = factors.filter((f) => f.status === 'verified');
    if (target.status === 'verified' && verified.length <= 1) {
      throw new AppError('VALIDATION_FAILED', 'Add a second authenticator before removing your only one. Staff must always have one.');
    }
    await getRepos().auth.removeMfaFactor(factorId);
  },
};

// END OF FILE
