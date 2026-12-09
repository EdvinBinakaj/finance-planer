import { useState } from "react";
import { Link, data } from "react-router";
import { ArrowLeft, Pencil, Plus, Receipt } from "lucide-react";
import type { Route } from "./+types/account-detail";
import { getSupabase } from "~/lib/auth.server";
import { loaderError } from "~/lib/finance.server";
import { addMonths, startOfMonth, startOfYear, today } from "~/lib/dates";
import { dec, sum, toChartNumber, toMoneyString } from "~/lib/money";
import { uuid } from "~/lib/validation";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { PageHeader } from "~/components/ui/page-header";
import { Button, buttonClass } from "~/components/ui/button";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { EmptyState } from "~/components/ui/empty-state";
import { Badge } from "~/components/ui/badge";
import { BarsChart, DonutChart, LinesChart } from "~/components/charts";
import { ACCOUNT_TYPE_META, Amount, TxTypeIcon } from "~/components/finance";
import { AccountDialog } from "~/components/forms/account-form";
import { TransactionDialog } from "~/components/forms/transaction-form";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  loaderData?.account.name ? [{ title: `${loaderData.account.name} — Ledgerly` }] : pageTitle(matches, "common.account");

export async function loader({ params, context }: Route.LoaderArgs) {
  const id = uuid.safeParse(params.accountId);
  if (!id.success) throw data("errors.accountNotFound", { status: 404 });
  const supabase = getSupabase(context);
  const now = today();
  const start = startOfMonth(addMonths(now, -11));

  const [acc, bal, history, flow, cats, recent] = await Promise.all([
    supabase.from("accounts").select("*").eq("id", id.data).maybeSingle(),
    supabase.rpc("account_balances", {}),
    supabase.rpc("balance_history", { p_start: start, p_end: now, p_account: id.data }),
    supabase.rpc("cashflow_by_month", { p_start: start, p_end: now, p_account: id.data }),
    supabase.rpc("category_totals", { p_start: startOfYear(now), p_end: now, p_type: "expense", p_account: id.data }),
    supabase
      .from("transactions")
      .select("*")
      .or(`account_id.eq.${id.data},transfer_account_id.eq.${id.data}`)
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(15),
  ]);
  if (acc.error) loaderError(acc.error, "account");
  if (!acc.data) throw data("errors.accountNotFound", { status: 404 });
  for (const r of [bal, history, flow, cats, recent]) if (r.error) loaderError(r.error, "account analytics");

  const balance = toMoneyString((bal.data ?? []).find((b) => b.account_id === id.data)?.balance ?? acc.data.initial_balance);
  const { data: names } = await supabase.from("accounts").select("id,name");
  return {
    account: { ...acc.data, balance },
    history: (history.data ?? []).map((h) => ({ month: h.month.slice(0, 7), balance: toChartNumber(h.balance) })),
    flow: (flow.data ?? []).map((f) => ({ month: f.month.slice(0, 7), income: toMoneyString(f.income), expense: toMoneyString(f.expense) })),
    categories: (cats.data ?? []).map((c) => ({ category_id: c.category_id, total: toMoneyString(c.total) })),
    recent: recent.data ?? [],
    accountNames: Object.fromEntries((names ?? []).map((n) => [n.id, n.name])),
    months: Array.from({ length: 12 }, (_, i) => addMonths(start, i).slice(0, 7)),
  };
}

export default function AccountDetail({ loaderData }: Route.ComponentProps) {
  const { account, history, flow, categories: catTotals, recent, accountNames, months } = loaderData;
  const { categories } = useAppData();
  const { money, date, month } = useFormat();
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const meta = ACCOUNT_TYPE_META[account.account_type] ?? ACCOUNT_TYPE_META.other;
  const cur = account.currency;
  const fmt = (v: number) => money(v, cur);
  const compact = (v: number) => money(v, cur, { compact: true });

  const flowByMonth = new Map(flow.map((f) => [f.month, f]));
  const flowData = months.map((m) => ({
    month: m,
    income: toChartNumber(flowByMonth.get(m)?.income),
    expense: toChartNumber(flowByMonth.get(m)?.expense),
  }));
  const thisMonth = flowByMonth.get(months[months.length - 1]);
  const totalIn = sum(flow.map((f) => f.income));
  const totalOut = sum(flow.map((f) => f.expense));

  const catName = new Map(categories.map((c) => [c.id, c]));
  const sorted = [...catTotals].sort((a, b) => dec(b.total).cmp(a.total));
  const donut = sorted.slice(0, 6).map((c) => ({
    name: c.category_id ? (catName.get(c.category_id)?.name ?? t("common.unknown")) : t("common.uncategorized"),
    value: toChartNumber(c.total),
    color: c.category_id ? (catName.get(c.category_id)?.color ?? undefined) : "#94a3b8",
  }));
  if (sorted.length > 6) donut.push({ name: t("common.other"), value: toChartNumber(sum(sorted.slice(6).map((c) => c.total))), color: "#94a3b8" });

  return (
    <>
      <Link to="/accounts" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> {t("nav.accounts")}
      </Link>
      <PageHeader
        title={account.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {account.institution && <span>{account.institution}</span>}
            <Badge>{t(`accountTypes.${account.account_type}`)}</Badge>
            <Badge>{cur}</Badge>
            {!account.is_active && <Badge tone="warning">{t("statuses.archived")}</Badge>}
          </span>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> {t("common.edit")}
            </Button>
            {account.is_active && (
              <Button onClick={() => setAdding(true)}>
                <Plus /> {t("transactions.form.add")}
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("accounts.currentBalance")} value={money(account.balance, cur)} />
        <StatCard label={t("accounts.form.openingBalance")} value={money(account.initial_balance, cur)} />
        <StatCard label={t("accounts.incomeThisMonth")} value={money(thisMonth?.income ?? 0, cur)} footer={<span>{t("accounts.last12", { amount: money(totalIn, cur) })}</span>} />
        <StatCard label={t("accounts.expensesThisMonth")} value={money(thisMonth?.expense ?? 0, cur)} footer={<span>{t("accounts.last12", { amount: money(totalOut, cur) })}</span>} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title={t("dashboard.widgets.balanceHistory")} description={t("accounts.balanceHistoryText")} />
          <CardBody>
            <LinesChart area data={history} xKey="month" series={[{ key: "balance", name: t("common.balance") }]} format={fmt} compactFormat={compact} labelFormat={(m) => month(m)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("accounts.inVsOut")} description={t("accounts.inVsOutText")} />
          <CardBody>
            <BarsChart
              data={flowData}
              xKey="month"
              series={[
                { key: "income", name: t("txTypes.income"), color: "var(--chart-2)" },
                { key: "expense", name: t("dashboard.expenses"), color: "var(--chart-1)" },
              ]}
              format={fmt}
              compactFormat={compact}
              labelFormat={(m) => month(m)}
            />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader title={t("dashboard.widgets.spendingByCategory")} description={t("common.thisYear")} />
          <CardBody>
            {donut.length ? (
              <DonutChart data={donut} format={fmt} centerLabel={t("common.total")} centerValue={compact(donut.reduce((s, d) => s + d.value, 0))} />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">{t("accounts.noExpensesYear")}</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title={t("accounts.recentActivity")}
            action={
              <Link to={`/transactions?account=${account.id}`} className={buttonClass("ghost", "sm")}>
                {t("common.viewAll")}
              </Link>
            }
          />
          <CardBody className="pt-3">
            {recent.length === 0 ? (
              <EmptyState icon={Receipt} title={t("transactions.empty")} className="py-8" />
            ) : (
              <ul className="divide-y divide-border">
                {recent.map((x) => {
                  const incoming = x.type === "income" || (x.type === "transfer" && x.transfer_account_id === account.id);
                  const amount = x.type === "transfer" && x.transfer_account_id === account.id ? (x.transfer_amount ?? x.amount) : x.amount;
                  return (
                    <li key={x.id} className="flex items-center gap-3 py-2.5">
                      <TxTypeIcon type={x.type} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium">{x.description}</p>
                        <p className="text-xs text-muted-foreground">
                          {date(x.transaction_date)}
                          {x.type === "transfer" &&
                            ` · ${x.transfer_account_id === account.id ? t("accounts.transferFrom", { name: accountNames[x.account_id] ?? "—" }) : t("accounts.transferTo", { name: accountNames[x.transfer_account_id ?? ""] ?? "—" })}`}
                        </p>
                      </div>
                      <Amount type={incoming ? "income" : "neutral"}>
                        {incoming ? "+" : "−"}
                        {money(amount, cur)}
                      </Amount>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
      <AccountDialog open={editing} onClose={() => setEditing(false)} account={account} />
      <TransactionDialog open={adding} onClose={() => setAdding(false)} defaultAccountId={account.id} />
    </>
  );
}
