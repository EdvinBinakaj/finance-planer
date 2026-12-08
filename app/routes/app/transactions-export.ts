import type { Route } from "./+types/transactions-export";
import { getSupabase } from "~/lib/auth.server";
import { loaderError } from "~/lib/finance.server";
import { parseTxFilters, txQuery } from "~/lib/transactions.server";
import { csvResponse, toCsv } from "~/lib/csv";
import { today } from "~/lib/dates";
import { toMoneyString } from "~/lib/money";

/** CSV export honouring the same filters as the transactions page. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const filters = parseTxFilters(new URL(request.url));
  const [{ data: rows, error }, { data: accounts }, { data: categories }] = await Promise.all([
    txQuery(supabase, filters).limit(50_000),
    supabase.from("accounts").select("id,name,currency"),
    supabase.from("categories").select("id,name"),
  ]);
  if (error) loaderError(error, "transactions");
  const acc = new Map((accounts ?? []).map((a) => [a.id, a]));
  const cat = new Map((categories ?? []).map((c) => [c.id, c.name]));
  const body = toCsv(
    ["date", "description", "type", "amount", "currency", "account", "to_account", "to_amount", "category", "merchant", "payment_method", "notes"],
    (rows ?? []).map((t) => [
      t.transaction_date,
      t.description,
      t.type,
      toMoneyString(t.amount),
      acc.get(t.account_id)?.currency ?? "",
      acc.get(t.account_id)?.name ?? "",
      t.transfer_account_id ? (acc.get(t.transfer_account_id)?.name ?? "") : "",
      t.transfer_account_id ? toMoneyString(t.transfer_amount ?? t.amount) : "",
      t.category_id ? (cat.get(t.category_id) ?? "") : "",
      t.merchant ?? "",
      t.payment_method ?? "",
      t.notes ?? "",
    ]),
  );
  return csvResponse(`transactions-${today()}.csv`, body);
}
