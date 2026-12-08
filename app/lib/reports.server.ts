import type { TypedSupabaseClient } from "./supabase.server";
import { loaderError } from "./finance.server";
import { monthRange, today } from "./dates";
import { dec, sum, toMoneyString } from "./money";
import type { Period } from "./periods";

/** Shared report computation used by the reports page and its CSV export. */
export async function buildReport(supabase: TypedSupabaseClient, period: Period, base: string, account?: string) {
  const acc = account ? { p_account: account } : {};
  const [flow, expenseCats, incomeCats, history, contributions, snapshots, budgets, progress, accounts, categories] = await Promise.all([
    supabase.rpc("cashflow_by_month", { p_start: period.from, p_end: period.to, ...acc }),
    supabase.rpc("category_totals", { p_start: period.from, p_end: period.to, p_type: "expense", ...acc }),
    supabase.rpc("category_totals", { p_start: period.from, p_end: period.to, p_type: "income", ...acc }),
    supabase.rpc("balance_history", { p_start: period.from, p_end: period.to, ...acc }),
    supabase.from("savings_contributions").select("amount,contribution_date").gte("contribution_date", period.from).lte("contribution_date", period.to),
    supabase.from("net_worth_snapshots").select("snapshot_date,total_assets,total_liabilities").gte("snapshot_date", period.from).lte("snapshot_date", period.to).order("snapshot_date"),
    supabase.from("budgets").select("id,name,amount,period,category_id"),
    supabase.rpc("budget_progress", { p_on: [period.to, today()].sort()[0] }),
    supabase.from("accounts").select("id,name,currency"),
    supabase.from("categories").select("id,name,color,type"),
  ]);
  for (const r of [flow, expenseCats, incomeCats, history, contributions, snapshots, budgets, progress, accounts, categories]) if (r.error) loaderError(r.error, "report");

  const months = monthRange(period.from, period.to);
  const flowBase = (flow.data ?? []).filter((f) => f.currency === base);
  const contrib = contributions.data ?? [];
  const monthly = months.map((m) => {
    const rows = flowBase.filter((f) => f.month.startsWith(m));
    const income = sum(rows.map((r) => r.income));
    const expense = sum(rows.map((r) => r.expense));
    const saved = sum(contrib.filter((c) => c.contribution_date.startsWith(m)).map((c) => c.amount));
    return { month: m, income: income.toFixed(2), expense: expense.toFixed(2), net: income.minus(expense).toFixed(2), saved: saved.toFixed(2) };
  });
  let running = dec(0);
  const cumulative = monthly.map((m) => {
    running = running.plus(m.net);
    return { month: m.month, cumulative: running.toFixed(2) };
  });

  const catMap = new Map((categories.data ?? []).map((c) => [c.id, c]));
  const catRows = (rows: typeof expenseCats.data) => {
    const own = (rows ?? []).filter((r) => r.currency === base);
    const total = sum(own.map((r) => r.total));
    return own
      .map((r) => ({
        category_id: r.category_id,
        name: r.category_id ? (catMap.get(r.category_id)?.name ?? "Unknown") : "Uncategorized",
        color: r.category_id ? (catMap.get(r.category_id)?.color ?? null) : null,
        total: toMoneyString(r.total),
        count: Number(r.tx_count),
        share: total.isZero() ? 0 : dec(r.total).div(total).times(100).toDecimalPlaces(1).toNumber(),
      }))
      .sort((a, b) => dec(b.total).cmp(a.total));
  };

  const accName = new Map((accounts.data ?? []).map((a) => [a.id, a]));
  const balanceAccounts = [...new Set((history.data ?? []).filter((h) => h.currency === base).map((h) => h.account_id))].slice(0, 6);
  const balanceSeries = months.map((m) => {
    const row: Record<string, string | number> = { month: m };
    for (const id of balanceAccounts) {
      const h = (history.data ?? []).find((x) => x.account_id === id && x.month.startsWith(m));
      row[id] = h ? Number(toMoneyString(h.balance)) : 0;
    }
    return row;
  });

  const spent = new Map((progress.data ?? []).map((p) => [p.budget_id, p]));
  const budgetPerf = (budgets.data ?? []).map((b) => {
    const p = spent.get(b.id);
    return { name: b.name, period: b.period, amount: toMoneyString(b.amount), spent: toMoneyString(p?.spent ?? 0), window: p ? `${p.window_start} – ${p.window_end}` : "" };
  });

  const totalIncome = sum(monthly.map((m) => m.income));
  const totalExpense = sum(monthly.map((m) => m.expense));
  const totalSaved = sum(monthly.map((m) => m.saved));
  return {
    summary: {
      income: totalIncome.toFixed(2),
      expense: totalExpense.toFixed(2),
      net: totalIncome.minus(totalExpense).toFixed(2),
      saved: totalSaved.toFixed(2),
      savingsRate: totalIncome.isZero() ? 0 : totalIncome.minus(totalExpense).div(totalIncome).times(100).toDecimalPlaces(1).toNumber(),
      avgMonthlyExpense: months.length ? totalExpense.div(months.length).toFixed(2) : "0.00",
    },
    monthly,
    cumulative,
    expenseCategories: catRows(expenseCats.data),
    incomeCategories: catRows(incomeCats.data),
    balanceAccounts: balanceAccounts.map((id) => ({ id, name: accName.get(id)?.name ?? "Account" })),
    balanceSeries,
    budgets: budgetPerf,
    netWorth: (snapshots.data ?? []).map((s) => ({ date: s.snapshot_date, assets: toMoneyString(s.total_assets), liabilities: toMoneyString(s.total_liabilities), net: dec(s.total_assets).minus(s.total_liabilities).toFixed(2) })),
  };
}
