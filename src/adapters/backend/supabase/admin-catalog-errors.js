// @path: src/adapters/backend/supabase/admin-catalog-errors.js
/**
 * Turns Supabase/Postgres errors from the catalog admin calls into AppError (PLAN_P8 024, added).
 * Database functions in migration 20261111000100 raise errors that start with a code:
 * "VALIDATION_FAILED: ...", "FORBIDDEN: ...", "NOT_FOUND: ...". Plain constraint errors are mapped by their SQLSTATE.
 * Shared by admin-categories.js and admin-navigation.js.
 */
import { AppError } from '../../../core/errors.js';

/** @param {{ message?: string, code?: string }} error @returns {AppError} */
export function mapCatalogError(error) {
  const message = String(error?.message || '');
  const coded = /^(VALIDATION_FAILED|FORBIDDEN|NOT_FOUND):\s*([\s\S]*)$/.exec(message);
  if (coded) return new AppError(coded[1], coded[2].trim());
  switch (error?.code) {
    case '23505':
      return new AppError('VALIDATION_FAILED', 'That address (slug) or name is already used. Choose another.');
    case '23514':
      return new AppError(
        'VALIDATION_FAILED',
        message.includes('two levels') ? 'Only two levels are allowed.' : 'Please check the values you entered.',
      );
    case '23503':
      return new AppError('VALIDATION_FAILED', 'Something else still uses this item.');
    case '42501':
      return new AppError('FORBIDDEN', 'You do not have permission to do this.');
    case '22P02':
      return new AppError('VALIDATION_FAILED', 'One of the values has the wrong format.');
    default:
      break;
  }
  if (!error?.code && /fetch|network|failed to load/i.test(message)) return new AppError('NETWORK');
  return new AppError('SERVER_ERROR');
}

/** @param {{ data: any, error: any }} result @returns {any} data, or throws AppError */
export function unwrapCatalog(result) {
  if (result?.error) throw mapCatalogError(result.error);
  return result?.data;
}

// END OF FILE
