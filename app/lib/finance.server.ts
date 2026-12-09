export { totalsByCurrency } from "./money";
import { data } from "react-router";
import type { PostgrestError } from "@supabase/supabase-js";
import type { TypedSupabaseClient } from "./supabase.server";
import type { AccountRow, CategoryRow, ProfileRow } from "./database.types";
import { parsePreferences, type FieldErrors, type Preferences } from "./validation";
import { dec, toMoneyString } from "./money";

/* ---------- action results ---------- */

export type MessageParams = Record<string, string | number>;

/**
 * Messages are translation keys (e.g. "toast.saved"); the browser translates
 * them with `params` for interpolation. Plain text is shown as-is.
 */
export type ActionResult =
  | { ok: true; message?: string; params?: MessageParams; intent?: string; id?: string }
  | { ok: false; error?: string; params?: MessageParams; errors?: FieldErrors; values?: Record<string, string>; intent?: string };

export function ok(message?: string, extra: { intent?: string; id?: string; params?: MessageParams } = {}): ActionResult {
  return { ok: true, message, ...extra };
}
export function fail(error: string, status = 400, intent?: string, params?: MessageParams) {
  return data<ActionResult>({ ok: false, error, intent, params }, { status });
}
export function invalid(errors: FieldErrors, values?: Record<string, string>, intent?: string) {
  return data<ActionResult>({ ok: false, errors, values, intent }, { status: 422 });
}

/** Errors raised with friendly text by our own RPC functions, mapped to translation keys. */
const RPC_MESSAGES: Record<string, string> = {
  "Category not found": "errors.notFound",
  "Debt not found": "errors.notFound",
  "Goal not found": "errors.notFound",
  "Plan not found": "errors.notFound",
  "Asset not found": "errors.notFound",
  "Amount must be positive": "validation.amountZero",
  "Amount must not be zero": "validation.amountZero",
  "Value must be zero or positive": "validation.amountNegative",
  "No rows to import": "errors.importEmpty",
  "Import at most 5000 rows at a time": "errors.importTooMany",
  "not authenticated": "errors.sessionExpired",
};

/** Turn database errors into safe, user-facing messages (translation keys, no internals leaked). */
export function dbMessage(error: PostgrestError | { message: string; code?: string } | null | undefined, fallback = "errors.generic"): string {
  if (!error) return fallback;
  const code = "code" in error ? error.code : undefined;
  switch (code) {
    case "23503":
      return "errors.referenced";
    case "23505":
      return "errors.duplicate";
    case "23514":
      return "errors.notAllowed";
    case "42501":
      return "errors.permission";
    case "PGRST116":
      return "errors.notFound";
    case "P0001":
      return RPC_MESSAGES[error.message] ?? fallback;
  }
  console.error("[db]", code ?? "", error.message);
  return fallback;
}

export function failDb(error: PostgrestError | null, intent?: string) {
  return fail(dbMessage(error), 400, intent);
}

/** Throw a 500 response for loader failures, logging without secrets. */
export function loaderError(error: PostgrestError | null, what: string): never {
  console.error(`[loader] ${what}:`, error?.code, error?.message);
  throw data("errors.loadFailed", { status: 500 });
}

/* ---------- shared reads ---------- */

export type Profile = Pick<ProfileRow, "id" | "full_name" | "avatar_url" | "currency" | "locale" | "timezone">;

export async function getProfile(supabase: TypedSupabaseClient, userId: string): Promise<{ profile: Profile; preferences: Preferences }> {
  let { data: row, error } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!row && !error) {
    // Users created before the bootstrap trigger existed get their profile now.
    await supabase.rpc("ensure_my_profile");
    ({ data: row, error } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle());
  }
  if (error || !row) loaderError(error, "profile");
  const { preferences, ...profile } = row;
  return { profile, preferences: parsePreferences(preferences) };
}

export type AccountWithBalance = AccountRow & { balance: string };

export async function getAccountsWithBalances(supabase: TypedSupabaseClient, opts: { includeArchived?: boolean } = {}) {
  let q = supabase.from("accounts").select("*").order("created_at", { ascending: true });
  if (!opts.includeArchived) q = q.eq("is_active", true);
  const [{ data: accounts, error }, { data: balances, error: bErr }] = await Promise.all([q, supabase.rpc("account_balances", {})]);
  if (error) loaderError(error, "accounts");
  if (bErr) loaderError(bErr, "account balances");
  const map = new Map((balances ?? []).map((b) => [b.account_id, toMoneyString(b.balance)]));
  return (accounts ?? []).map((a) => ({ ...a, balance: map.get(a.id) ?? toMoneyString(a.initial_balance) })) as AccountWithBalance[];
}

export async function getCategories(supabase: TypedSupabaseClient): Promise<CategoryRow[]> {
  const { data: rows, error } = await supabase.from("categories").select("*").order("type").order("name");
  if (error) loaderError(error, "categories");
  return rows ?? [];
}

/** Sum balances of accounts in the base currency; report the others separately. */

export function str(v: FormDataEntryValue | null): string {
  return typeof v === "string" ? v : "";
}
