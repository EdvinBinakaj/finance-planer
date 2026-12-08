import type { TypedSupabaseClient } from "./supabase.server";

export { TX_PAGE_SIZE } from "./transactions";
export const TX_SORTS = ["date_desc", "date_asc", "amount_desc", "amount_asc"] as const;
export type TxSort = (typeof TX_SORTS)[number];

export type TxFilters = {
  q: string;
  type: "" | "income" | "expense" | "transfer";
  account: string;
  category: string;
  from: string;
  to: string;
  sort: TxSort;
  page: number;
};

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export function parseTxFilters(url: URL): TxFilters {
  const p = url.searchParams;
  const type = p.get("type") ?? "";
  const sort = (p.get("sort") ?? "date_desc") as TxSort;
  const account = p.get("account") ?? "";
  const category = p.get("category") ?? "";
  return {
    q: (p.get("q") ?? "").slice(0, 100),
    type: (["income", "expense", "transfer"].includes(type) ? type : "") as TxFilters["type"],
    account: isUuid(account) ? account : "",
    category: isUuid(category) || category === "none" ? category : "",
    from: isDate(p.get("from") ?? "") ? p.get("from")! : "",
    to: isDate(p.get("to") ?? "") ? p.get("to")! : "",
    sort: TX_SORTS.includes(sort) ? sort : "date_desc",
    page: Math.max(1, Math.min(10_000, Number.parseInt(p.get("page") ?? "1", 10) || 1)),
  };
}

/** Builds the filtered transactions query (RLS limits rows to the caller). */
export function txQuery(supabase: TypedSupabaseClient, f: TxFilters, opts: { count?: boolean } = {}) {
  let q = supabase.from("transactions").select("*", opts.count ? { count: "exact" } : undefined);
  if (f.q) {
    // Strip PostgREST filter syntax characters before building the OR filter.
    const term = f.q.replace(/[,()*%\\:"]/g, " ").trim();
    if (term) q = q.or(`description.ilike.*${term}*,merchant.ilike.*${term}*,notes.ilike.*${term}*`);
  }
  if (f.type) q = q.eq("type", f.type);
  if (f.account) q = q.or(`account_id.eq.${f.account},transfer_account_id.eq.${f.account}`);
  if (f.category === "none") q = q.is("category_id", null);
  else if (f.category) q = q.eq("category_id", f.category);
  if (f.from) q = q.gte("transaction_date", f.from);
  if (f.to) q = q.lte("transaction_date", f.to);
  const [col, dir] = f.sort.startsWith("amount") ? ["amount", f.sort.endsWith("asc")] : ["transaction_date", f.sort.endsWith("asc")];
  q = q.order(col, { ascending: dir }).order("created_at", { ascending: dir });
  return q;
}
