/**
 * Repository registry.
 *
 * Services never import an adapter. They call getRepos().<name> and the registry returns whichever
 * adapter was plugged in: the Supabase one in the browser (wired in adapters/backend/supabase/index.js),
 * or the in-memory one in tests.
 */
import { AppError } from '../core/errors.js';
import { REPOSITORY_METHODS } from './types.js';

/** @type {Record<string, any>|null} */
let active = null;

/**
 * Names of repositories that must exist before services can run.
 * `payment` and `storage` are optional until a page needs them.
 */
const REQUIRED = ['auth', 'profile', 'catalog', 'cart', 'wishlist', 'address', 'pricing', 'order', 'returns', 'review', 'support', 'content'];

/**
 * Returns a list of problems with a set of repositories (empty list = complete).
 * @param {Record<string, any>} repos
 * @param {{ partial?: boolean }} [opts]  partial = only check the names that are present
 * @returns {string[]}
 */
export function checkRepositories(repos, opts = {}) {
  const problems = [];
  const names = opts.partial ? Object.keys(repos) : [...REQUIRED, ...Object.keys(repos).filter((n) => !REQUIRED.includes(n))];
  for (const name of names) {
    const wanted = REPOSITORY_METHODS[name];
    if (!wanted) {
      problems.push(`unknown repository "${name}"`);
      continue;
    }
    const repo = repos[name];
    if (!repo) {
      problems.push(`missing repository "${name}"`);
      continue;
    }
    for (const method of wanted) {
      if (typeof repo[method] !== 'function') problems.push(`${name}.${method} is missing`);
    }
  }
  return problems;
}

/**
 * Plug in the repositories. Throws if one is incomplete, so a half-built adapter is found at start-up.
 * @param {Record<string, any>} repos
 * @param {{ partial?: boolean }} [opts]
 */
export function setRepos(repos, opts = {}) {
  const problems = checkRepositories(repos, opts);
  if (problems.length) {
    throw new AppError('CONFIG_MISSING', 'The data layer is not complete.', { problems });
  }
  active = Object.freeze({ ...repos });
}

/** Removes the active repositories (tests). */
export function resetRepos() {
  active = null;
}

/** @returns {boolean} */
export function hasRepos() {
  return active !== null;
}

/**
 * @returns {Record<string, any>}
 * @throws {AppError} CONFIG_MISSING when nothing was plugged in yet
 */
export function getRepos() {
  if (!active) throw new AppError('CONFIG_MISSING', 'The data layer has not been started.');
  return active;
}

// END OF FILE
