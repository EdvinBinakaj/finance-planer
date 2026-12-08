import { redirect } from "react-router";
import type { EmailOtpType } from "@supabase/supabase-js";
import type { Route } from "./+types/callback";
import { getSupabase, safeRedirectPath } from "~/lib/auth.server";

/**
 * Landing point for links in Supabase emails (signup confirmation,
 * password recovery). Supports both the PKCE `code` flow and the
 * `token_hash` flow, then sets the session cookie and redirects.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const next = safeRedirectPath(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const supabase = getSupabase(context);

  const linkError = url.searchParams.get("error_description");
  if (linkError) throw redirect(`/login?error=${encodeURIComponent("That link is invalid or has expired.")}`);

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) throw redirect(next);
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) throw redirect(type === "recovery" ? "/reset-password" : next);
  }

  const fallback = next === "/reset-password" ? "/forgot-password" : "/login";
  throw redirect(`${fallback}?error=${encodeURIComponent("That link is invalid or has expired. Please try again.")}`);
}
