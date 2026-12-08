import { useState } from "react";
import { Link, data } from "react-router";
import { ArrowLeft, Pencil, Plus, Receipt } from "lucide-react";
import type { Route } from "./+types/account-detail";
import { getSupabase } from "~/lib/auth.server";
import { loaderError } from "~/lib/finance.server";
import { addMonths, formatMonthLabel, startOfMonth, startOfYear, today } from "~/lib/dates";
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

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `${loaderData?.account.name ?? "Account"} — Ledgerly` }];

export async function loader({ params, context }: Route.LoaderArgs) {
  const id = uuid.safeParse(params.accountId);
  if (!id.success) throw data("Account not found", { status: 404 });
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
  if (!acc.data) throw data("Account not found", { status: 404 });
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
  const { money, date } = useFormat();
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
    name: c.category_id ? (catName.get(c.category_id)?.name ?? "Unknown") : "Uncategorized",
    value: toChartNumber(c.total),
    color: c.category_id ? (catName.get(c.category_id)?.color ?? undefined) : "#94a3b8",
  }));
  if (sorted.length > 6) donut.push({ name: "Other", value: toChartNumber(sum(sorted.slice(6).map((c) => c.total))), color: "#94a3b8" });

  return (
    <>
      <Link to="/accounts" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Accounts
      </Link>
      <PageHeader
        title={account.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {account.institution && <span>{account.institution}</span>}
            <Badge>{meta.label}</Badge>
            <Badge>{cur}</Badge>
            {!account.is_active && <Badge tone="warning">Archived</Badge>}
          </span>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
            {account.is_active && (
              <Button onClick={() => setAdding(true)}>
                <Plus /> Add transaction
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Current balance" value={money(account.balance, cur)} />
        <StatCard label="Opening balance" value={money(account.initial_balance, cur)} />
        <StatCard label="Income this month" value={money(thisMonth?.income ?? 0, cur)} footer={<span>12 mo: {money(totalIn, cur)}</span>} />
        <StatCard label="Expenses this month" value={money(thisMonth?.expense ?? 0, cur)} footer={<span>12 mo: {money(totalOut, cur)}</span>} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Balance history" description="Month-end balance, last 12 months" />
          <CardBody>
            <LinesChart area data={history} xKey="month" series={[{ key: "balance", name: "Balance" }]} format={fmt} compactFormat={compact} labelFormat={(m) => formatMonthLabel(m)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Money in vs. out" description="Income and expenses per month (transfers excluded)" />
          <CardBody>
            <BarsChart
              data={flowData}
              xKey="month"
              series={[
                { key: "income", name: "Income", color: "var(--chart-2)" },
                { key: "expense", name: "Expenses", color: "var(--chart-1)" },
              ]}
              format={fmt}
              compactFormat={compact}
              labelFormat={(m) => formatMonthLabel(m)}
            />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader title="Spending by category" description="This year" />
          <CardBody>
            {donut.length ? (
              <DonutChart data={donut} format={fmt} centerLabel="Total" centerValue={compact(donut.reduce((s, d) => s + d.value, 0))} />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">No expenses this year.</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Recent activity"
            action={
              <Link to={`/transactions?account=${account.id}`} className={buttonClass("ghost", "sm")}>
                View all
              </Link>
            }
          />
          <CardBody className="pt-3">
            {recent.length === 0 ? (
              <EmptyState icon={Receipt} title="No transactions yet" className="py-8" />
            ) : (
              <ul className="divide-y divide-border">
                {recent.map((t) => {
                  const incoming = t.type === "income" || (t.type === "transfer" && t.transfer_account_id === account.id);
                  const amount = t.type === "transfer" && t.transfer_account_id === account.id ? (t.transfer_amount ?? t.amount) : t.amount;
                  return (
                    <li key={t.id} className="flex items-center gap-3 py-2.5">
                      <TxTypeIcon type={t.type} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium">{t.description}</p>
                        <p className="text-xs text-muted-foreground">
                          {date(t.transaction_date)}
                          {t.type === "transfer" &&
                            ` · ${t.transfer_account_id === account.id ? `from ${accountNames[t.account_id] ?? "account"}` : `to ${accountNames[t.transfer_account_id ?? ""] ?? "account"}`}`}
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
