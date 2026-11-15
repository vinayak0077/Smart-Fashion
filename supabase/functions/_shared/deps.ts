// The ONLY file in supabase/functions that imports the Supabase library.
// Every other file imports createClient / SupabaseClient from here, so the version is pinned in one place.
// To change the version, change the number in the two lines below (and nothing else).
// Edge Functions run on Supabase's servers (Deno), so this is server code, not browser code.

export { createClient } from 'npm:@supabase/supabase-js@2.45.4';
export type { SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';

// END OF FILE
