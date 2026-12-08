import { createServerClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { getServerEnv } from "./env.server";

export type TypedSupabaseClient = SupabaseClient<Database>;

export const REMEMBER_COOKIE = "fp-remember";

/**
 * Creates a per-request Supabase client that reads the session from the
 * request cookies and writes refreshed tokens into `responseHeaders`.
 * Uses the publishable key, so every query runs as the signed-in user under RLS.
 */
export function createServerSupabaseClient(
  request: Request,
  responseHeaders: Headers,
  opts: { remember?: boolean } = {},
): TypedSupabaseClient {
  const env = getServerEnv();
  const cookieHeader = request.headers.get("Cookie") ?? "";
  const remember = opts.remember ?? !cookieHeader.includes(`${REMEMBER_COOKIE}=0`);

  return createServerClient<Database>(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return parseCookieHeader(cookieHeader).map((c) => ({ name: c.name, value: c.value ?? "" }));
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          const opts = { ...options, httpOnly: false, sameSite: "lax" as const, secure: env.NODE_ENV === "production", path: "/" };
          // "Remember me" off: keep the auth cookie for the browser session only.
          if (!remember && value) {
            delete opts.maxAge;
            delete opts.expires;
          }
          responseHeaders.append("Set-Cookie", serializeCookieHeader(name, value, opts));
        }
        for (const [key, value] of Object.entries(headers ?? {})) responseHeaders.set(key, value);
      },
    },
  });
}
