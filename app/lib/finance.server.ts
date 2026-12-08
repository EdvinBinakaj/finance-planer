export { totalsByCurrency } from "./money";
import { data } from "react-router";
import type { PostgrestError } from "@supabase/supabase-js";
import type { TypedSupabaseClient } from "./supabase.server";
import type { AccountRow, CategoryRow, ProfileRow } from "./database.types";
import { parsePreferences, type FieldErrors, type Preferences } from "./validation";
import { dec, toMoneyString } from "./money";

/* ---------- action results ---------- */

export type ActionResult =
  | { ok: true; message?: string; intent?: string; id?: string }
  | { ok: false; error?: string; errors?: FieldErrors; values?: Record<string, string>; intent?: string };

export function ok(message?: string, extra: { intent?: string; id?: string } = {}): ActionResult {
  return { ok: true, message, ...extra };
}
export function fail(error: string, status = 400, intent?: string) {
  return data<ActionResult>({ ok: false, error, intent }, { status });
}
export function invalid(errors: FieldErrors, values?: Record<string, string>, intent?: string) {
  return data<ActionResult>({ ok: false, errors, values, intent }, { status: 422 });
}

/** Turn database errors into safe, user-facing messages (no internals leaked). */
export function dbMessage(error: PostgrestError | { message: string; code?: string } | null | undefined, fallback = "Something went wrong. Please try again."): string {
  if (!error) return fallback;
  const code = "code" in error ? error.code : undefined;
  switch (code) {
    case "23503":
      return "This record is still referenced by other data.";
    case "23505":
      return "A record like this already exists.";
    case "23514":
      return "Some values are not allowed. Please check the form.";
    case "42501":
      return "You do not have permission to do that.";
    case "PGRST116":
      return "Record not found.";
    case "P0001":
      return error.message; // raised by our own RPCs with friendly text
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
  throw data(`Unable to load ${what}.`, { status: 500 });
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
