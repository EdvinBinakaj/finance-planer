import { useState } from "react";
import { Link, useFetcher } from "react-router";
import { ArrowRight, CalendarClock, LayoutGrid, PiggyBank, Plus, Receipt, Scale, Target, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import type { Route } from "./+types/dashboard";
import { getSupabase } from "~/lib/auth.server";
import { getProfile, loaderError } from "~/lib/finance.server";
import { getUser } from "~/lib/auth.server";
import { addDays, addMonths, formatMonthLabel, hourIn, monthRange, relativeDays, startOfMonth, today } from "~/lib/dates";
import { dec, percent, sum, toChartNumber, toMoneyString } from "~/lib/money";
import { pctChange, resolvePeriod } from "~/lib/periods";
import { DASHBOARD_WIDGETS, type DashboardWidget } from "~/lib/validation";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { Button, buttonClass } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Checkbox, Select } from "~/components/ui/input";
import { BarsChart, DonutChart, LinesChart } from "~/components/charts";
import { Amount, CategoryBadge, TxTypeIcon } from "~/components/finance";
import { PeriodFilter } from "~/components/period-filter";
import { TransactionDialog } from "~/components/forms/transaction-form";
import { Badge } from "~/components/ui/badge";

export const meta: Route.MetaFunction = () => [{ title: "Dashboard — Ledgerly" }];

const WIDGET_LABELS: Record<DashboardWidget, string> = {
  stats: "Key figures",
  incomeExpenses: "Income vs. expenses",
  balanceHistory: "Balance history",
  spendingByCategory: "Spending by category",
  cashFlow: "Monthly cash flow",
  budgetProgress: "Budget progress",
  savingsProgress: "Savings progress",
  upcomingBills: "Upcoming bills",
  recentTransactions: "Recent transactions",
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const url = new URL(request.url);
  const period = resolvePeriod(url.searchParams);
  const account = /^[0-9a-f-]{36}$/i.test(url.searchParams.get("account") ?? "") ? url.searchParams.get("account")! : undefined;
  const granularity = url.searchParams.get("view") === "yearly" ? "yearly" : "monthly";
  const now = today();
  const { profile } = await getProfile(supabase, user.id);
  const base = profile.currency;

  // Chart window: at least 12 months, or 5 years for the yearly view, always covering the selected period.
  const chartStart = granularity === "yearly" ? `${Number(now.slice(0, 4)) - 4}-01-01` : [startOfMonth(addMonths(now, -11)), period.from].sort()[0];
  const flowStart = [chartStart, period.prevFrom].sort()[0];
  const flowEnd = [now, period.to].sort().reverse()[0];
  const acc = account ? { p_account: account } : {};

  const [flow, cats, history, budgets, progress, goals, bills, recent, netWorth] = await Promise.all([
    supabase.rpc("cashflow_by_month", { p_start: flowStart, p_end: flowEnd, ...acc }),
    supabase.rpc("category_totals", { p_start: period.from, p_end: period.to, p_type: "expense", ...acc }),
    supabase.rpc("balance_history", { p_start: chartStart, p_end: now, ...acc }),
    supabase.from("budgets").select("id,name,amount,category_id,period,alert_percentage").order("name"),
    supabase.rpc("budget_progress", { p_on: now }),
    supabase.from("savings_goals").select("*").in("status", ["active", "paused"]).order("target_date", { ascending: true, nullsFirst: false }),
    supabase
      .from("recurring_payments")
      .select("*")
      .eq("is_active", true)
      .eq("type", "expense")
      .gte("next_due_date", addDays(now, -7))
      .lte("next_due_date", addDays(now, 30))
      .order("next_due_date")
      .limit(6),
    (account
      ? supabase.from("transactions").select("*").or(`account_id.eq.${account},transfer_account_id.eq.${account}`)
      : supabase.from("transactions").select("*")
    )
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(7),
    supabase.rpc("net_worth_now", {}),
  ]);
  for (const r of [flow, cats, history, budgets, progress, goals, bills, recent, netWorth]) if (r.error) loaderError(r.error, "dashboard");

  // Only the base currency is aggregated; never mix currencies without FX.
  const flowBase = (flow.data ?? []).filter((f) => f.currency === base);
  const inRange = (m: string, a: string, b: string) => m >= startOfMonth(a) && m <= b;
  const totals = (a: string, b: string) => {
    const rows = flowBase.filter((f) => inRange(f.month, a, b));
    return { income: sum(rows.map((r) => r.income)), expense: sum(rows.map((r) => r.expense)) };
  };
  const cur = totals(period.from, period.to);
  const prev = totals(period.prevFrom, period.prevTo);

  // Cash-flow series
  const buckets = granularity === "yearly" ? Array.from({ length: 5 }, (_, i) => String(Number(now.slice(0, 4)) - 4 + i)) : monthRange(chartStart, now);
  const flowSeries = buckets.map((key) => {
    const rows = flowBase.filter((f) => f.month.startsWith(key));
    const income = sum(rows.map((r) => r.income));
    const expense = sum(rows.map((r) => r.expense));
    return { key, income: toChartNumber(income), expense: toChartNumber(expense), net: toChartNumber(income.minus(expense)) };
  });

  // Balance history (base-currency accounts summed per month)
  // Yearly view uses each year's latest month-end; monthly view uses every month-end.
  const baseHistory = (history.data ?? []).filter((h) => h.currency === base);
  const latestMonthOfYear = new Map<string, string>();
  for (const h of baseHistory) {
    const y = h.month.slice(0, 4);
    if ((latestMonthOfYear.get(y) ?? "") < h.month) latestMonthOfYear.set(y, h.month);
  }
  const histMap = new Map<string, ReturnType<typeof dec>>();
  for (const h of baseHistory) {
    if (granularity === "yearly" && latestMonthOfYear.get(h.month.slice(0, 4)) !== h.month) continue;
    const k = granularity === "yearly" ? h.month.slice(0, 4) : h.month.slice(0, 7);
    histMap.set(k, (histMap.get(k) ?? dec(0)).plus(h.balance));
  }
  const balanceSeries = [...histMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => ({ key, balance: toChartNumber(v) }));

  const spentMap = new Map((progress.data ?? []).map((p) => [p.budget_id, p]));
  const budgetRows = (budgets.data ?? []).map((b) => ({
    ...b,
    amount: toMoneyString(b.amount),
    spent: toMoneyString(spentMap.get(b.id)?.spent ?? 0),
  }));
  const remainingBudget = sum(budgetRows.map((b) => dec(b.amount).minus(b.spent)));

  const nw = netWorth.data?.[0];
  return {
    period,
    account: account ?? "",
    granularity,
    base,
    stats: {
      income: cur.income.toFixed(2),
      expense: cur.expense.toFixed(2),
      incomeChange: pctChange(cur.income.toNumber(), prev.income.toNumber()),
      expenseChange: pctChange(cur.expense.toNumber(), prev.expense.toNumber()),
      netWorth: nw ? dec(nw.total_assets).minus(nw.total_liabilities).toFixed(2) : "0.00",
      totalSavings: sum((goals.data ?? []).map((g) => g.current_amount)).toFixed(2),
      remainingBudget: remainingBudget.toFixed(2),
      hasBudgets: budgetRows.length > 0,
    },
    flowSeries,
    balanceSeries,
    categoryTotals: (cats.data ?? []).filter((c) => c.currency === base).map((c) => ({ category_id: c.category_id, total: toMoneyString(c.total) })),
    budgets: budgetRows,
    goals: (goals.data ?? []).slice(0, 5),
    bills: bills.data ?? [],
    recent: recent.data ?? [],
  };
}

function CustomizeDialog({ open, onClose, widgets }: { open: boolean; onClose: () => void; widgets: DashboardWidget[] }) {
  const fetcher = useFetcher();
  const [selected, setSelected] = useState<Set<DashboardWidget>>(new Set(widgets));
  useFetcherToast(fetcher, () => onClose());
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Customize dashboard"
      description="Choose which widgets appear on your dashboard."
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={() => setSelected(new Set(DASHBOARD_WIDGETS))}>
            Show all
          </Button>
          <Button
            loading={fetcher.state !== "idle"}
            onClick={() =>
              fetcher.submit(
                { intent: "widgets", widgets: DASHBOARD_WIDGETS.filter((w) => selected.has(w)).join(",") },
                { method: "post", action: "/api/preferences" },
              )
            }
          >
            Save
          </Button>
        </>
      }
    >
      <ul className="space-y-1">
        {DASHBOARD_WIDGETS.map((w) => (
          <li key={w}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted">
              <Checkbox
                checked={selected.has(w)}
                onChange={() =>
                  setSelected((s) => {
                    const n = new Set(s);
                    if (n.has(w)) n.delete(w);
                    else n.add(w);
                    return n;
                  })
                }
              />
              {WIDGET_LABELS[w]}
            </label>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
  const d = loaderData;
  const { profile, preferences, accounts, categories } = useAppData();
  const { money, date } = useFormat();
  const [customizing, setCustomizing] = useState(false);
  const [adding, setAdding] = useState(false);
  const show = new Set(preferences.dashboardWidgets);
  const fmt = (v: number) => money(v);
  const compact = (v: number) => money(v, undefined, { compact: true });
  const labelFmt = (k: string) => (k.length === 4 ? k : formatMonthLabel(k));
  const accountsBase = accounts.filter((a) => a.currency === profile.currency && (!d.account || a.id === d.account));
  const totalBalance = sum(accountsBase.map((a) => a.balance));
  const otherCurrencyCount = accounts.filter((a) => a.currency !== profile.currency).length;
  const catById = new Map(categories.map((c) => [c.id, c]));
  const accName = new Map(accounts.map((a) => [a.id, a]));

  const sortedCats = [...d.categoryTotals].sort((a, b) => dec(b.total).cmp(a.total));
  const donut = sortedCats.slice(0, 6).map((c) => ({
    name: c.category_id ? (catById.get(c.category_id)?.name ?? "Unknown") : "Uncategorized",
    value: toChartNumber(c.total),
    color: c.category_id ? (catById.get(c.category_id)?.color ?? undefined) : "#94a3b8",
  }));
  if (sortedCats.length > 6) donut.push({ name: "Other", value: toChartNumber(sum(sortedCats.slice(6).map((c) => c.total))), color: "#94a3b8" });

  const firstName = profile.full_name?.split(" ")[0];
  const hour = hourIn(profile.timezone);
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  if (!accounts.length) {
    return (
      <>
        <PageHeader title={`${greeting}${firstName ? `, ${firstName}` : ""}`} description="Let's set up your finance workspace." />
        <Card>
          <EmptyState
            icon={Wallet}
            title="Add your first account"
            description="Accounts hold your balances. Add a checking account, cash, credit card or savings account to start tracking income and expenses."
            action={
              <Link to="/accounts" className={buttonClass("primary")}>
                <Plus /> Create account
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={`${greeting}${firstName ? `, ${firstName}` : ""}`}
        description={`${d.period.label} · ${date(d.period.from)} – ${date(d.period.to)}`}
        actions={
          <>
            <Button variant="outline" onClick={() => setCustomizing(true)}>
              <LayoutGrid /> Customize
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add transaction
            </Button>
          </>
        }
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <PeriodFilter
          period={d.period}
          accounts={accounts}
          account={d.account}
          extra={
            <div className="w-32">
              <Select name="view" defaultValue={d.granularity} aria-label="Chart granularity">
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
            </div>
          }
        />
        {otherCurrencyCount > 0 && (
          <p className="text-xs text-muted-foreground">
            Totals in {profile.currency}; {otherCurrencyCount} account{otherCurrencyCount === 1 ? "" : "s"} in other currencies shown separately.
          </p>
        )}
      </div>

      {show.has("stats") && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total balance" icon={Wallet} value={money(totalBalance)} footer={<span>{accountsBase.length} account{accountsBase.length === 1 ? "" : "s"}</span>} />
          <StatCard label="Income" icon={TrendingUp} value={money(d.stats.income)} change={d.stats.incomeChange} changeLabel="vs. previous period" />
          <StatCard label="Expenses" icon={TrendingDown} value={money(d.stats.expense)} change={d.stats.expenseChange} invertChange changeLabel="vs. previous period" />
          <StatCard label="Net worth" icon={Scale} value={money(d.stats.netWorth)} footer={<Link to="/net-worth" className="hover:text-foreground">Assets − liabilities →</Link>} />
          <StatCard label="Net cash flow" icon={ArrowRight} value={<span className={dec(d.stats.income).minus(d.stats.expense).isNegative() ? "text-danger" : ""}>{money(dec(d.stats.income).minus(d.stats.expense))}</span>} footer={<span>{d.period.label}</span>} />
          <StatCard label="Total savings" icon={PiggyBank} value={money(d.stats.totalSavings)} footer={<Link to="/savings" className="hover:text-foreground">Across active goals →</Link>} />
          <StatCard
            label="Remaining budget"
            icon={Target}
            value={d.stats.hasBudgets ? <span className={dec(d.stats.remainingBudget).isNegative() ? "text-danger" : ""}>{money(d.stats.remainingBudget)}</span> : "—"}
            footer={<Link to="/budgets" className="hover:text-foreground">{d.stats.hasBudgets ? "Current periods →" : "Create a budget →"}</Link>}
          />
          <StatCard
            label="Upcoming bills"
            icon={CalendarClock}
            value={money(sum(d.bills.filter((b) => b.next_due_date && b.next_due_date >= today()).map((b) => b.amount)))}
            footer={<span>Next 30 days</span>}
          />
        </div>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {show.has("incomeExpenses") && (
          <Card>
            <CardHeader title="Income vs. expenses" description={d.granularity === "yearly" ? "Per year" : "Per month"} />
            <CardBody>
              <BarsChart
                data={d.flowSeries}
                xKey="key"
                series={[
                  { key: "income", name: "Income", color: "var(--chart-2)" },
                  { key: "expense", name: "Expenses", color: "var(--chart-1)" },
                ]}
                format={fmt}
                compactFormat={compact}
                labelFormat={labelFmt}
              />
            </CardBody>
          </Card>
        )}
        {show.has("balanceHistory") && (
          <Card>
            <CardHeader title="Balance history" description={`Combined ${profile.currency} balance at period end`} />
            <CardBody>
              <LinesChart area data={d.balanceSeries} xKey="key" series={[{ key: "balance", name: "Balance" }]} format={fmt} compactFormat={compact} labelFormat={labelFmt} />
            </CardBody>
          </Card>
        )}
        {show.has("spendingByCategory") && (
          <Card>
            <CardHeader title="Spending by category" description={d.period.label} action={<Link to="/reports" className={buttonClass("ghost", "sm")}>Reports</Link>} />
            <CardBody>
              {donut.length ? (
                <DonutChart data={donut} format={fmt} centerLabel="Spent" centerValue={compact(toChartNumber(d.stats.expense))} />
              ) : (
                <EmptyState icon={Receipt} title="No expenses in this period" className="py-8" />
              )}
            </CardBody>
          </Card>
        )}
        {show.has("cashFlow") && (
          <Card>
            <CardHeader title="Monthly cash flow" description="Net income minus expenses" />
            <CardBody>
              <BarsChart data={d.flowSeries} xKey="key" series={[{ key: "net", name: "Net cash flow" }]} format={fmt} compactFormat={compact} labelFormat={labelFmt} />
            </CardBody>
          </Card>
        )}
        {show.has("budgetProgress") && (
          <Card>
            <CardHeader title="Budget progress" description="Current period" action={<Link to="/budgets" className={buttonClass("ghost", "sm")}>Manage</Link>} />
            <CardBody className="space-y-4">
              {d.budgets.length === 0 ? (
                <EmptyState icon={Target} title="No budgets yet" className="py-6" action={<Link to="/budgets" className={buttonClass("outline", "sm")}>Create budget</Link>} />
              ) : (
                d.budgets.slice(0, 6).map((b) => {
                  const pct = percent(b.spent, b.amount);
                  return (
                    <div key={b.id}>
                      <div className="mb-1.5 flex items-center justify-between text-[13px]">
                        <span className="font-medium">{b.name}</span>
                        <span className="tabular text-muted-foreground">
                          {money(b.spent)} / {money(b.amount)}
                        </span>
                      </div>
                      <Progress value={pct} label={`${b.name} budget used`} tone={pct >= 100 ? "danger" : pct >= b.alert_percentage ? "warning" : "primary"} />
                    </div>
                  );
                })
              )}
            </CardBody>
          </Card>
        )}
        {show.has("savingsProgress") && (
          <Card>
            <CardHeader title="Savings progress" action={<Link to="/savings" className={buttonClass("ghost", "sm")}>All goals</Link>} />
            <CardBody className="space-y-4">
              {d.goals.length === 0 ? (
                <EmptyState icon={PiggyBank} title="No savings goals" className="py-6" action={<Link to="/savings" className={buttonClass("outline", "sm")}>Create goal</Link>} />
              ) : (
                d.goals.map((g) => {
                  const pct = percent(g.current_amount, g.target_amount);
                  return (
                    <div key={g.id}>
                      <div className="mb-1.5 flex items-center justify-between text-[13px]">
                        <span className="flex items-center gap-2 font-medium">
                          {g.name} {g.status === "paused" && <Badge>Paused</Badge>}
                        </span>
                        <span className="tabular text-muted-foreground">{Math.round(pct)}%</span>
                      </div>
                      <Progress value={pct} tone="success" label={`${g.name} progress`} />
                      <p className="tabular mt-1 text-xs text-muted-foreground">
                        {money(g.current_amount)} of {money(g.target_amount)}
                        {g.target_date && ` · by ${date(g.target_date)}`}
                      </p>
                    </div>
                  );
                })
              )}
            </CardBody>
          </Card>
        )}
        {show.has("upcomingBills") && (
          <Card>
            <CardHeader title="Upcoming bills" description="Next 30 days" action={<Link to="/recurring" className={buttonClass("ghost", "sm")}>Manage</Link>} />
            <CardBody className="pt-3">
              {d.bills.length === 0 ? (
                <EmptyState icon={CalendarClock} title="No upcoming bills" className="py-6" />
              ) : (
                <ul className="divide-y divide-border">
                  {d.bills.map((b) => (
                    <li key={b.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium">{b.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {b.next_due_date && `${date(b.next_due_date)} · ${relativeDays(b.next_due_date)}`}
                        </p>
                      </div>
                      <Amount className={b.next_due_date && b.next_due_date < today() ? "text-danger" : undefined}>
                        {money(b.amount, accName.get(b.account_id)?.currency)}
                      </Amount>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        )}
        {show.has("recentTransactions") && (
          <Card>
            <CardHeader title="Recent transactions" action={<Link to="/transactions" className={buttonClass("ghost", "sm")}>View all</Link>} />
            <CardBody className="pt-3">
              {d.recent.length === 0 ? (
                <EmptyState icon={Receipt} title="No transactions yet" className="py-6" action={<Button size="sm" variant="outline" onClick={() => setAdding(true)}>Add transaction</Button>} />
              ) : (
                <ul className="divide-y divide-border">
                  {d.recent.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 py-2.5">
                      <TxTypeIcon type={t.type} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium">{t.description}</p>
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {date(t.transaction_date)} ·{" "}
                          {t.type === "transfer" ? "Transfer" : <CategoryBadge category={t.category_id ? catById.get(t.category_id) : null} />}
                        </p>
                      </div>
                      <Amount type={t.type}>
                        {t.type === "expense" ? "−" : t.type === "income" ? "+" : ""}
                        {money(t.amount, accName.get(t.account_id)?.currency)}
                      </Amount>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        )}
      </div>
      {preferences.dashboardWidgets.length === 0 && (
        <Card>
          <EmptyState icon={LayoutGrid} title="All widgets are hidden" action={<Button onClick={() => setCustomizing(true)}>Customize dashboard</Button>} />
        </Card>
      )}
      <CustomizeDialog key={String(customizing)} open={customizing} onClose={() => setCustomizing(false)} widgets={preferences.dashboardWidgets} />
      <TransactionDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
