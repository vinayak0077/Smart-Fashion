// The two ways an Edge Function talks to the database:
//   adminClient()  uses the service-role key. It can do anything and ignores row-level security.
//                  Use it only AFTER the caller has been checked (auth.ts, order-access.ts) and the input validated.
//   userClient()   acts as the signed-in caller (their own token), so has_permission() and row-level security see THEM.
// The service-role key lives only in the Edge Function secrets (Supabase fills it in). Never log it, never return it.

import { createClient, type SupabaseClient } from './deps.ts';
import { requireEnv } from './env.ts';

const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

let cachedAdmin: SupabaseClient | null = null;

export function adminClient(): SupabaseClient {
  if (!cachedAdmin) {
    cachedAdmin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), { auth: NO_SESSION });
  }
  return cachedAdmin;
}

/** authHeader is the full "Bearer <token>" value of the caller's request. A new client per request: never cached. */
export function userClient(authHeader: string): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), {
    auth: NO_SESSION,
    global: { headers: { Authorization: authHeader } },
  });
}

// END OF FILE
