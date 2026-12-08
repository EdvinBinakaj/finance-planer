import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import type { PublicEnv } from "./public-env";

let client: SupabaseClient<Database> | null = null;

/** Browser client: publishable key only, used for auth state sync across tabs. */
export function getBrowserSupabaseClient(env: PublicEnv) {
  if (!client) client = createBrowserClient<Database>(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY);
  return client;
}
