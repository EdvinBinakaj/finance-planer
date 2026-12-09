import { useMemo } from "react";
import { Download, Printer } from "lucide-react";
import type { Route } from "./+types/reports";
import { getSupabase, getUser } from "~/lib/auth.server";
import { getProfile } from "~/lib/finance.server";
import { resolvePeriod } from "~/lib/periods";
import { buildReport } from "~/lib/reports.server";
import { dec, percent, toChartNumber } from "~/lib/money";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { PageHeader } from "~/components/ui/page-header";
import { Button, buttonClass } from "~/components/ui/button";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { Progress } from "~/components/ui/progress";
import { BarsChart, DonutChart, LinesChart, SERIES } from "~/components/charts";
import { PeriodFilter } from "~/components/period-filter";
import { cn } from "~/components/ui/cn";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.reports");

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
  const t = useT();
  const catLabel = useCatLabel();
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">{t("reports.noData")}</p>;
  return (
    <table className="w-full text-[13px]">
      <thead className="text-left text-xs text-muted-foreground">
        <tr>
          <th className="py-1.5 font-medium">{t("common.category")}</th>
          <th className="py-1.5 text-right font-medium">{t("nav.transactions")}</th>
          <th className="py-1.5 text-right font-medium">{t("reports.share")}</th>
          <th className="py-1.5 text-right font-medium">{t("common.total")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="border-t border-border">
            <td className="py-2">
              <span className="flex items-center gap-2">
                <span className="size-2.5 rounded-sm" style={{ background: r.color ?? "#94a3b8" }} />
                {catLabel(r.name)}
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

/** Server rows use English placeholders for missing categories (also used by the CSV export). */
function useCatLabel() {
  const t = useT();
  return (name: string) => (name === "Uncategorized" ? t("common.uncategorized") : name === "Unknown" ? t("common.unknown") : name);
}

export default function Reports({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const catLabel = useCatLabel();
  const { period, account, report: r } = loaderData;
  const { accounts, profile } = useAppData();
  const { money, date, month } = useFormat();
  const fmt = (v: number) => money(v);
  const compact = (v: number) => money(v, undefined, { compact: true });
  const label = (m: string) => month(m);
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
    const top = rows.slice(0, 6).map((c) => ({ name: catLabel(c.name), value: toChartNumber(c.total), color: c.color ?? undefined }));
    if (rows.length > 6) top.push({ name: t("common.other"), value: rows.slice(6).reduce((s, c) => s + toChartNumber(c.total), 0), color: "#94a3b8" });
    return top;
  };

  return (
    <>
      <PageHeader
        title={t("nav.reports")}
        description={t("reports.description", { from: date(period.from), to: date(period.to), currency: profile.currency })}
        actions={
          <>
            <a href={`/reports/export.csv?report=monthly&${query}`} className={buttonClass("outline")} download>
              <Download /> {t("transactions.exportCsv")}
            </a>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer /> {t("reports.print")}
            </Button>
          </>
        }
      />
      <div className="mb-5">
        <PeriodFilter period={period} accounts={accounts} account={account} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("reports.totalIncome")} value={money(r.summary.income)} />
        <StatCard label={t("reports.totalExpenses")} value={money(r.summary.expense)} footer={<span>{t("reports.avgPerMonth", { amount: money(r.summary.avgMonthlyExpense) })}</span>} />
        <StatCard label={t("dashboard.netCashFlow")} value={<span className={dec(r.summary.net).isNegative() ? "text-danger" : ""}>{money(r.summary.net)}</span>} />
        <StatCard label={t("reports.savingsRate")} value={`${r.summary.savingsRate}%`} footer={<span>{t("reports.intoGoals", { amount: money(r.summary.saved) })}</span>} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title={t("reports.monthlyIncomeExpenses")} action={<ExportLink report="monthly" query={query} />} />
          <CardBody>
            <BarsChart
              data={monthlyChart}
              xKey="month"
              series={[
                { key: "income", name: t("txTypes.income"), color: "var(--chart-2)" },
                { key: "expense", name: t("dashboard.expenses"), color: "var(--chart-1)" },
              ]}
              format={fmt}
              compactFormat={compact}
              labelFormat={label}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("reports.cashFlow")} description={t("reports.cashFlowText")} />
          <CardBody>
            <LinesChart
              data={r.monthly.map((m, i) => ({ month: m.month, net: toChartNumber(m.net), cumulative: toChartNumber(r.cumulative[i].cumulative) }))}
              xKey="month"
              series={[
                { key: "net", name: t("reports.monthlyNet") },
                { key: "cumulative", name: t("reports.cumulative") },
              ]}
              format={fmt}
              compactFormat={compact}
              labelFormat={label}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title={t("reports.monthlyReport")} description={t("reports.monthlyReportText")} action={<ExportLink report="monthly" query={query} />} />
        <CardBody className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 font-medium">{t("reports.month")}</th>
                <th className="py-1.5 text-right font-medium">{t("txTypes.income")}</th>
                <th className="py-1.5 text-right font-medium">{t("dashboard.expenses")}</th>
                <th className="py-1.5 text-right font-medium">{t("reports.net")}</th>
                <th className="py-1.5 text-right font-medium">{t("reports.saved")}</th>
              </tr>
            </thead>
            <tbody>
              {r.monthly.map((m) => (
                <tr key={m.month} className="border-t border-border">
                  <td className="py-2">{month(m.month)}</td>
                  <td className="tabular py-2 text-right text-success">{money(m.income)}</td>
                  <td className="tabular py-2 text-right">{money(m.expense)}</td>
                  <td className={cn("tabular py-2 text-right font-medium", dec(m.net).isNegative() && "text-danger")}>{money(m.net)}</td>
                  <td className="tabular py-2 text-right text-muted-foreground">{money(m.saved)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-border font-semibold">
                <td className="py-2">{t("common.total")}</td>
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
          <CardHeader title={t("dashboard.widgets.spendingByCategory")} action={<ExportLink report="expense-categories" query={query} />} />
          <CardBody className="space-y-6">
            {r.expenseCategories.length > 0 && <DonutChart data={donut(r.expenseCategories)} format={fmt} centerLabel={t("dashboard.expenses")} centerValue={compact(toChartNumber(r.summary.expense))} />}
            <CategoryTable rows={r.expenseCategories} money={(v) => money(v)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("reports.incomeByCategory")} action={<ExportLink report="income-categories" query={query} />} />
          <CardBody className="space-y-6">
            {r.incomeCategories.length > 0 && <DonutChart data={donut(r.incomeCategories)} format={fmt} centerLabel={t("txTypes.income")} centerValue={compact(toChartNumber(r.summary.income))} />}
            <CategoryTable rows={r.incomeCategories} money={(v) => money(v)} />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title={t("reports.accountHistory")} description={t("reports.accountHistoryText")} />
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
          <CardHeader title={t("reports.savingsPerformance")} description={t("reports.savingsPerformanceText")} />
          <CardBody>
            <BarsChart data={monthlyChart} xKey="month" series={[{ key: "saved", name: t("reports.saved"), color: "var(--chart-2)" }]} format={fmt} compactFormat={compact} labelFormat={label} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("reports.budgetPerformance")} description={t("reports.budgetPerformanceText")} action={<ExportLink report="budgets" query={query} />} />
          <CardBody className="space-y-4">
            {r.budgets.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t("reports.noBudgets")}</p>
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
                    <Progress value={pct} label={t("budgets.usedLabel", { name: b.name })} />
                  </div>
                );
              })
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("reports.netWorthDevelopment")} description={t("reports.netWorthText")} action={<ExportLink report="net-worth" query={query} />} />
          <CardBody>
            {r.netWorth.length ? (
              <LinesChart
                data={r.netWorth.map((n) => ({ date: n.date, net: toChartNumber(n.net), assets: toChartNumber(n.assets), liabilities: toChartNumber(n.liabilities) }))}
                xKey="date"
                series={[
                  { key: "net", name: t("nav.netWorth") },
                  { key: "assets", name: t("netWorth.assets"), color: "var(--chart-2)" },
                  { key: "liabilities", name: t("netWorth.liabilities"), color: "var(--chart-3)" },
                ]}
                format={fmt}
                compactFormat={compact}
                labelFormat={(d) => date(d)}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">{t("reports.noSnapshots")}</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
