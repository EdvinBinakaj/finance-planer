import { redirect, type MiddlewareFunction, type RouterContextProvider } from "react-router";
import { responseHeadersContext, supabaseContext, userContext } from "./context";
import { createServerSupabaseClient } from "./supabase.server";

/**
 * Root middleware: one Supabase client per request. Any cookies it writes
 * (token refresh, sign-in, sign-out) are appended to whatever response the
 * route produces, including redirects and error responses.
 */
export const supabaseMiddleware: MiddlewareFunction<Response> = async ({ request, context }, next) => {
  const headers = new Headers();
  context.set(responseHeadersContext, headers);
  context.set(supabaseContext, createServerSupabaseClient(request, headers));
  const response = await next();
  return withHeaders(response, headers);
};

export function withHeaders(response: Response, headers: Headers): Response {
  if (![...headers.keys()].length) return response;
  try {
    for (const [key, value] of headers.entries()) {
      if (key.toLowerCase() === "set-cookie") continue;
      response.headers.set(key, value);
    }
    for (const cookie of headers.getSetCookie()) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch {
    // Immutable headers (e.g. some redirect responses): clone into a new Response.
    const merged = new Headers(response.headers);
    for (const cookie of headers.getSetCookie()) merged.append("Set-Cookie", cookie);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
  }
}

/**
 * Protected-area middleware. auth.getUser() validates the JWT with Supabase
 * Auth (and refreshes the session when needed); never trust getSession() alone.
 */
export const requireUserMiddleware: MiddlewareFunction<Response> = async ({ request, context }) => {
  const supabase = context.get(supabaseContext);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    const url = new URL(request.url);
    const params = new URLSearchParams();
    const target = url.pathname + url.search;
    if (target !== "/" && !url.pathname.endsWith(".data")) params.set("redirectTo", target);
    if (error && error.name !== "AuthSessionMissingError") params.set("reason", "expired");
    throw redirect(`/login${params.size ? `?${params}` : ""}`);
  }
  context.set(userContext, data.user);
};

/** Accessors used by loaders/actions (middleware guarantees they are set). */
export function getSupabase(context: Readonly<RouterContextProvider>) {
  return context.get(supabaseContext);
}
export function getUser(context: Readonly<RouterContextProvider>) {
  return context.get(userContext);
}
export function getResponseHeaders(context: Readonly<RouterContextProvider>) {
  return context.get(responseHeadersContext);
}

/** Only allow same-origin relative redirects (prevents open redirects). */
export function safeRedirectPath(value: FormDataEntryValue | string | null | undefined, fallback = "/"): string {
  const v = typeof value === "string" ? value : "";
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return fallback;
  return v;
}
