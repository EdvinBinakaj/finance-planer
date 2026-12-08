import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { getServerEnv } from "./env.server";

/**
 * Privileged client using SUPABASE_SECRET_KEY. Bypasses RLS.
 * Only for explicitly administrative server work (account deletion,
 * the scheduled recurring-payment job). Never for regular user requests.
 */
export function createAdminSupabaseClient() {
  const env = getServerEnv();
  if (!env.SUPABASE_SECRET_KEY || env.SUPABASE_SECRET_KEY.startsWith("YOUR_")) {
    throw new Error("SUPABASE_SECRET_KEY is not configured; this privileged operation is unavailable.");
  }
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
