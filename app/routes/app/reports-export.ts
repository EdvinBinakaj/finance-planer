import type { Route } from "./+types/reports-export";
import { getSupabase, getUser } from "~/lib/auth.server";
import { getProfile } from "~/lib/finance.server";
import { resolvePeriod } from "~/lib/periods";
import { buildReport } from "~/lib/reports.server";
import { csvResponse, toCsv } from "~/lib/csv";

/** CSV export of a report section: ?report=monthly|expense-categories|income-categories|budgets|net-worth */
export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const url = new URL(request.url);
  const period = resolvePeriod(url.searchParams, "last_12m");
  const account = /^[0-9a-f-]{36}$/i.test(url.searchParams.get("account") ?? "") ? url.searchParams.get("account")! : undefined;
  const { profile } = await getProfile(supabase, getUser(context).id);
  const r = await buildReport(supabase, period, profile.currency, account);
  const kind = url.searchParams.get("report") ?? "monthly";
  const suffix = `${period.from}_${period.to}.csv`;
  switch (kind) {
    case "expense-categories":
    case "income-categories": {
      const rows = kind === "expense-categories" ? r.expenseCategories : r.incomeCategories;
      return csvResponse(`${kind}-${suffix}`, toCsv(["category", `total_${profile.currency}`, "share_percent", "transactions"], rows.map((c) => [c.name, c.total, c.share, c.count])));
    }
    case "budgets":
      return csvResponse(`budgets-${suffix}`, toCsv(["budget", "period", "window", "amount", "spent"], r.budgets.map((b) => [b.name, b.period, b.window, b.amount, b.spent])));
    case "net-worth":
      return csvResponse(`net-worth-${suffix}`, toCsv(["date", "assets", "liabilities", "net_worth"], r.netWorth.map((n) => [n.date, n.assets, n.liabilities, n.net])));
    default:
      return csvResponse(
        `monthly-report-${suffix}`,
        toCsv(["month", `income_${profile.currency}`, `expenses_${profile.currency}`, "net", "saved"], r.monthly.map((m) => [m.month, m.income, m.expense, m.net, m.saved])),
      );
  }
}
