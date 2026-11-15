/**
 * THE ONLY place that creates the Supabase client (PART 0.4, D12).
 *
 * "Remember me": the session is kept in localStorage when remember is true and in sessionStorage
 * when it is false. The choice itself is stored under one small key so a page reload keeps it.
 * Session lifetime is still controlled by your Supabase Auth settings.
 */
import { createClient } from '@supabase/supabase-js';
import { getConfig } from '../../../config/index.js';
import { AppError } from '../../../core/errors.js';

const REMEMBER_KEY = 'sf:auth-remember';

/** @returns {Storage|null} */
function safeStorage(kind) {
  try {
    const s = kind === 'local' ? window.localStorage : window.sessionStorage;
    const probe = 'sf:probe';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

const memory = new Map();

/** Reads whether the person ticked "remember me" (default true). */
export function getRemember() {
  const local = safeStorage('local');
  if (!local) return true;
  return local.getItem(REMEMBER_KEY) !== '0';
}

/**
 * Sets the choice. Moves any existing session to the right place so sign-in and reload agree.
 * @param {boolean} remember
 */
export function setRemember(remember) {
  const local = safeStorage('local');
  const session = safeStorage('session');
  if (local) local.setItem(REMEMBER_KEY, remember ? '1' : '0');
  if (!local || !session) return;
  const from = remember ? session : local;
  const to = remember ? local : session;
  for (const key of Object.keys(from)) {
    if (key.startsWith('sb-')) {
      to.setItem(key, from.getItem(key));
      from.removeItem(key);
    }
  }
}

/** Storage adapter handed to Supabase Auth. */
const authStorage = {
  getItem(key) {
    const local = safeStorage('local');
    const session = safeStorage('session');
    return (local && local.getItem(key)) ?? (session && session.getItem(key)) ?? memory.get(key) ?? null;
  },
  setItem(key, value) {
    const remember = getRemember();
    const target = safeStorage(remember ? 'local' : 'session');
    if (target) {
      target.setItem(key, value);
      const other = safeStorage(remember ? 'session' : 'local');
      if (other) other.removeItem(key);
    } else {
      memory.set(key, value);
    }
  },
  removeItem(key) {
    const local = safeStorage('local');
    const session = safeStorage('session');
    if (local) local.removeItem(key);
    if (session) session.removeItem(key);
    memory.delete(key);
  },
};

let client = null;

/**
 * @returns {import('@supabase/supabase-js').SupabaseClient}
 * @throws {AppError} CONFIG_MISSING if the public settings are not filled in
 */
export function getClient() {
  if (client) return client;
  const cfg = getConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    throw new AppError('CONFIG_MISSING', 'The site is not connected to its backend yet.');
  }
  client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: {
      storage: authStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
  return client;
}

/** Tests only. */
export function resetClient() {
  client = null;
}

// END OF FILE
