import { data } from "react-router";
import type { Route } from "./+types/language";
import { getResponseHeaders } from "~/lib/auth.server";
import { isLang, langCookie } from "~/lib/i18n";

/** Saves the UI language chosen before sign-in (cookie only; signed-in users use their profile). */
export async function action({ request, context }: Route.ActionArgs) {
  const lang = (await request.formData()).get("lang");
  if (!isLang(lang)) return data({ ok: false as const }, { status: 400 });
  getResponseHeaders(context).append("Set-Cookie", langCookie(lang, process.env.NODE_ENV === "production"));
  return { ok: true as const };
}

export function loader() {
  throw data("errors.notFoundText", { status: 404 });
}
