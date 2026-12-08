import type { Route } from "./+types/export";
import { getSupabase, getUser } from "~/lib/auth.server";
import { loaderError } from "~/lib/finance.server";

const TABLES = [
  "accounts",
  "categories",
  "transactions",
  "budgets",
  "recurring_payments",
  "savings_goals",
  "savings_contributions",
  "debts",
  "debt_payments",
  "financial_plans",
  "planned_transactions",
  "assets",
  "asset_valuations",
  "net_worth_snapshots",
  "financial_notes",
] as const;

/** Full JSON export of the signed-in user's data (RLS scopes every query to the session user). */
export async function loader({ context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const profile = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (profile.error) loaderError(profile.error, "export");
  const out: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    format: "ledgerly-export/v1",
    user: { id: user.id, email: user.email },
    profile: profile.data,
  };
  for (const table of TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(table).select("*").range(from, from + 999);
      if (error) loaderError(error, "export");
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    out[table] = rows;
  }
  return new Response(JSON.stringify(out, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="ledgerly-export-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
