import { useMemo } from "react";
import { Download, Printer } from "lucide-react";
import type { Route } from "./+types/reports";
import { getSupabase, getUser } from "~/lib/auth.server";
import { getProfile } from "~/lib/finance.server";
import { resolvePeriod } from "~/lib/periods";
import { buildReport } from "~/lib/reports.server";
import { dec, percent, toChartNumber } from "~/lib/money";
import { formatMonthLabel } from "~/lib/dates";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { PageHeader } from "~/components/ui/page-header";
import { Button, buttonClass } from "~/components/ui/button";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { Progress } from "~/components/ui/progress";
import { BarsChart, DonutChart, LinesChart, SERIES } from "~/components/charts";
import { PeriodFilter } from "~/components/period-filter";
import { cn } from "~/components/ui/cn";

export const meta: Route.MetaFunction = () => [{ title: "Reports & analytics — Ledgerly" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const url = new URL(request.url);
  const period = resolvePeriod(url.searchParams, "last_12m");
  const account = /^[0-9a-f-]{36}$/i.test(url.searchParams.get("account") ?? "") ? url.searchParams.get("account")! : "";
  const { profile } = await getProfile(supabase, getUser(context).id);
  const report = await buildReport(supabase, period, profile.currency, account || undefined);
  return { period, account, report };
}

function ExportLink({ report, query }: { report: string; query: string }) {
  return (
    <a href={`/reports/export.csv?report=${report}&${query}`} className={cn(buttonClass("ghost", "sm"), "no-print")} download>
      <Download /> CSV
    </a>
  );
}

function CategoryTable({ rows, money }: { rows: { name: string; total: string; share: number; count: number; color: string | null }[]; money: (v: string) => string }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">No data in this period.</p>;
  return (
    <table className="w-full text-[13px]">
      <thead className="text-left text-xs text-muted-foreground">
        <tr>
          <th className="py-1.5 font-medium">Category</th>
          <th className="py-1.5 text-right font-medium">Transactions</th>
          <th className="py-1.5 text-right font-medium">Share</th>
          <th className="py-1.5 text-right font-medium">Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="border-t border-border">
            <td className="py-2">
              <span className="flex items-center gap-2">
                <span className="size-2.5 rounded-sm" style={{ background: r.color ?? "#94a3b8" }} />
                {r.name}
              </span>
            </td>
            <td className="tabular py-2 text-right text-muted-foreground">{r.count}</td>
            <td className="tabular py-2 text-right text-muted-foreground">{r.share}%</td>
            <td className="tabular py-2 text-right font-medium">{money(r.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Reports({ loaderData }: Route.ComponentProps) {
  const { period, account, report: r } = loaderData;
  const { accounts, profile } = useAppData();
  const { money, date } = useFormat();
  const fmt = (v: number) => money(v);
  const compact = (v: number) => money(v, undefined, { compact: true });
  const label = (m: string) => formatMonthLabel(m);
  const query = useMemo(() => {
    const p = new URLSearchParams({ range: period.preset });
    if (period.preset === "custom") {
      p.set("from", period.from);
      p.set("to", period.to);
    }
    if (account) p.set("account", account);
    return p.toString();
  }, [period, account]);

  const monthlyChart = r.monthly.map((m) => ({ month: m.month, income: toChartNumber(m.income), expense: toChartNumber(m.expense), net: toChartNumber(m.net), saved: toChartNumber(m.saved) }));
  const donut = (rows: typeof r.expenseCategories) => {
    const top = rows.slice(0, 6).map((c) => ({ name: c.name, value: toChartNumber(c.total), color: c.color ?? undefined }));
    if (rows.length > 6) top.push({ name: "Other", value: rows.slice(6).reduce((s, c) => s + toChartNumber(c.total), 0), color: "#94a3b8" });
    return top;
  };

  return (
    <>
      <PageHeader
        title="Reports & analytics"
        description={`${date(period.from)} – ${date(period.to)} · amounts in ${profile.currency}`}
        actions={
          <>
            <a href={`/reports/export.csv?report=monthly&${query}`} className={buttonClass("outline")} download>
              <Download /> Export CSV
            </a>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer /> Print
            </Button>
          </>
        }
      />
      <div className="mb-5">
        <PeriodFilter period={period} accounts={accounts} account={account} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total income" value={money(r.summary.income)} />
        <StatCard label="Total expenses" value={money(r.summary.expense)} footer={<span>Ø {money(r.summary.avgMonthlyExpense)} / month</span>} />
        <StatCard label="Net cash flow" value={<span className={dec(r.summary.net).isNegative() ? "text-danger" : ""}>{money(r.summary.net)}</span>} />
        <StatCard label="Savings rate" value={`${r.summary.savingsRate}%`} footer={<span>{money(r.summary.saved)} into goals</span>} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Monthly income & expenses" action={<ExportLink report="monthly" query={query} />} />
          <CardBody>
            <BarsChart
              data={monthlyChart}
              xKey="month"
              series={[
                { key: "income", name: "Income", color: "var(--chart-2)" },
                { key: "expense", name: "Expenses", color: "var(--chart-1)" },
              ]}
              format={fmt}
              compactFormat={compact}
              labelFormat={label}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Cash flow analysis" description="Monthly net and cumulative result" />
          <CardBody>
            <LinesChart
              data={r.monthly.map((m, i) => ({ month: m.month, net: toChartNumber(m.net), cumulative: toChartNumber(r.cumulative[i].cumulative) }))}
              xKey="month"
              series={[
                { key: "net", name: "Monthly net" },
                { key: "cumulative", name: "Cumulative" },
              ]}
              format={fmt}
              compactFormat={compact}
              labelFormat={label}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Monthly report" description="Income, expenses, net result and savings contributions per month" action={<ExportLink report="monthly" query={query} />} />
        <CardBody className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 font-medium">Month</th>
                <th className="py-1.5 text-right font-medium">Income</th>
                <th className="py-1.5 text-right font-medium">Expenses</th>
                <th className="py-1.5 text-right font-medium">Net</th>
                <th className="py-1.5 text-right font-medium">Saved</th>
              </tr>
            </thead>
            <tbody>
              {r.monthly.map((m) => (
                <tr key={m.month} className="border-t border-border">
                  <td className="py-2">{formatMonthLabel(m.month)}</td>
                  <td className="tabular py-2 text-right text-success">{money(m.income)}</td>
                  <td className="tabular py-2 text-right">{money(m.expense)}</td>
                  <td className={cn("tabular py-2 text-right font-medium", dec(m.net).isNegative() && "text-danger")}>{money(m.net)}</td>
                  <td className="tabular py-2 text-right text-muted-foreground">{money(m.saved)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-border font-semibold">
                <td className="py-2">Total</td>
                <td className="tabular py-2 text-right">{money(r.summary.income)}</td>
                <td className="tabular py-2 text-right">{money(r.summary.expense)}</td>
                <td className="tabular py-2 text-right">{money(r.summary.net)}</td>
                <td className="tabular py-2 text-right">{money(r.summary.saved)}</td>
              </tr>
            </tbody>
          </table>
        </CardBody>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Spending by category" action={<ExportLink report="expense-categories" query={query} />} />
          <CardBody className="space-y-6">
            {r.expenseCategories.length > 0 && <DonutChart data={donut(r.expenseCategories)} format={fmt} centerLabel="Expenses" centerValue={compact(toChartNumber(r.summary.expense))} />}
            <CategoryTable rows={r.expenseCategories} money={(v) => money(v)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Income by category" action={<ExportLink report="income-categories" query={query} />} />
          <CardBody className="space-y-6">
            {r.incomeCategories.length > 0 && <DonutChart data={donut(r.incomeCategories)} format={fmt} centerLabel="Income" centerValue={compact(toChartNumber(r.summary.income))} />}
            <CategoryTable rows={r.incomeCategories} money={(v) => money(v)} />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Account balance history" description="Month-end balance per account" />
          <CardBody>
            {r.balanceAccounts.length ? (
              <LinesChart
                data={r.balanceSeries}
                xKey="month"
                series={r.balanceAccounts.map((a, i) => ({ key: a.id, name: a.name, color: SERIES[i] }))}
                format={fmt}
                compactFormat={compact}
                labelFormat={label}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">No accounts in {profile.currency}.</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Savings performance" description="Contributions to savings goals per month" />
          <CardBody>
            <BarsChart data={monthlyChart} xKey="month" series={[{ key: "saved", name: "Saved", color: "var(--chart-2)" }]} format={fmt} compactFormat={compact} labelFormat={label} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Budget performance" description="Spending in each budget's current period" action={<ExportLink report="budgets" query={query} />} />
          <CardBody className="space-y-4">
            {r.budgets.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No budgets defined.</p>
            ) : (
              r.budgets.map((b) => {
                const pct = percent(b.spent, b.amount);
                return (
                  <div key={b.name}>
                    <div className="mb-1.5 flex justify-between text-[13px]">
                      <span className="font-medium">{b.name}</span>
                      <span className="tabular text-muted-foreground">
                        {money(b.spent)} / {money(b.amount)} · {Math.round(pct)}%
                      </span>
                    </div>
                    <Progress value={pct} label={`${b.name} used`} />
                  </div>
                );
              })
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Net worth development" description="From snapshots in this period" action={<ExportLink report="net-worth" query={query} />} />
          <CardBody>
            {r.netWorth.length ? (
              <LinesChart
                data={r.netWorth.map((n) => ({ date: n.date, net: toChartNumber(n.net), assets: toChartNumber(n.assets), liabilities: toChartNumber(n.liabilities) }))}
                xKey="date"
                series={[
                  { key: "net", name: "Net worth" },
                  { key: "assets", name: "Assets", color: "var(--chart-2)" },
                  { key: "liabilities", name: "Liabilities", color: "var(--chart-3)" },
                ]}
                format={fmt}
                compactFormat={compact}
                labelFormat={(d) => date(d)}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">No net worth snapshots in this period.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
