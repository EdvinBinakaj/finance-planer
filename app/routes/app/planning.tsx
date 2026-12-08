import { useState } from "react";
import { Form, Link, useFetcher, useSubmit, data, redirect } from "react-router";
import { CalendarRange, LineChart as LineChartIcon, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import type { Route } from "./+types/planning";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, getAccountsWithBalances, invalid, loaderError, ok, str, totalsByCurrency } from "~/lib/finance.server";
import { parseForm, PlanSchema, uuid } from "~/lib/validation";
import type { FinancialPlanRow } from "~/lib/database.types";
import { dec, sum, toChartNumber } from "~/lib/money";
import { addMonths, endOfMonth, endOfYear, formatMonthLabel, startOfMonth, startOfYear, today } from "~/lib/dates";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select, Textarea } from "~/components/ui/input";
import { Dropdown, DropdownItem, DropdownSeparator } from "~/components/ui/dropdown";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { LinesChart } from "~/components/charts";
import { PlanDialog } from "~/components/forms/plan-form";

export const meta: Route.MetaFunction = () => [{ title: "Financial planning — Ledgerly" }];

const money2 = /^-?\d{1,12}(\.\d{1,2})?$/;
const pct = /^-?\d{1,3}(\.\d{1,2})?$/;

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const url = new URL(request.url);
  const [plans, items, accounts, recurring] = await Promise.all([
    supabase.from("financial_plans").select("*").order("start_date", { ascending: false }),
    supabase.from("planned_transactions").select("plan_id,type,amount,status"),
    getAccountsWithBalances(supabase),
    supabase.from("recurring_payments").select("amount,type,frequency,account_id").eq("is_active", true),
  ]);
  if (plans.error) loaderError(plans.error, "plans");
  if (items.error) loaderError(items.error, "planned items");
  if (recurring.error) loaderError(recurring.error, "recurring payments");

  const summary = new Map<string, { income: string; outflow: string; savings: string; count: number }>();
  for (const p of plans.data ?? []) {
    const own = (items.data ?? []).filter((i) => i.plan_id === p.id && i.status !== "cancelled");
    summary.set(p.id, {
      income: sum(own.filter((i) => i.type === "income").map((i) => i.amount)).toFixed(2),
      outflow: sum(own.filter((i) => i.type === "expense" || i.type === "purchase").map((i) => i.amount)).toFixed(2),
      savings: sum(own.filter((i) => i.type === "savings").map((i) => i.amount)).toFixed(2),
      count: own.length,
    });
  }

  // Projection assumptions (user-entered, defaults derived from recurring payments).
  const { data: profile } = await supabase.from("profiles").select("currency").single();
  const base = profile?.currency ?? "EUR";
  const perMonth = { weekly: [52, 12], biweekly: [26, 12], monthly: [1, 1], quarterly: [1, 3], yearly: [1, 12] } as const;
  const baseAcc = new Set(accounts.filter((a) => a.currency === base).map((a) => a.id));
  const rec = (recurring.data ?? []).filter((r) => baseAcc.has(r.account_id));
  const recMonthly = (t: "income" | "expense") =>
    sum(rec.filter((r) => r.type === t).map((r) => dec(r.amount).times(perMonth[r.frequency][0]).div(perMonth[r.frequency][1]))).toFixed(2);

  const q = url.searchParams;
  const start = totalsByCurrency(accounts, base).total;
  const assumptions = {
    start: money2.test(q.get("start") ?? "") ? q.get("start")! : start,
    income: money2.test(q.get("income") ?? "") ? q.get("income")! : recMonthly("income"),
    expenses: money2.test(q.get("expenses") ?? "") ? q.get("expenses")! : recMonthly("expense"),
    growth: pct.test(q.get("growth") ?? "") ? q.get("growth")! : "0",
    months: ["12", "24", "36", "60"].includes(q.get("months") ?? "") ? q.get("months")! : "12",
  };
  const months = Number(assumptions.months);
  const monthlyRate = dec(assumptions.growth).div(100).div(12);
  let balance = dec(assumptions.start);
  const projection = [{ month: today().slice(0, 7), balance: toChartNumber(balance), contributions: toChartNumber(balance) }];
  let contributed = dec(assumptions.start);
  for (let i = 1; i <= months; i++) {
    const net = dec(assumptions.income).minus(assumptions.expenses);
    balance = balance.times(monthlyRate.plus(1)).plus(net);
    contributed = contributed.plus(net);
    projection.push({ month: addMonths(today(), i).slice(0, 7), balance: toChartNumber(balance), contributions: toChartNumber(contributed) });
  }

  return {
    plans: plans.data ?? [],
    summary: Object.fromEntries(summary),
    assumptions,
    projection,
    endBalance: balance.toFixed(2),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));
  if (intent === "create" || intent === "update") {
    const parsed = parseForm(PlanSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const d = { ...parsed.data };
    if (!d.end_date) d.end_date = d.plan_type === "monthly" ? endOfMonth(d.start_date) : d.plan_type === "yearly" ? endOfYear(d.start_date) : null;
    if (d.plan_type === "monthly") d.start_date = startOfMonth(d.start_date);
    if (d.plan_type === "yearly") d.start_date = startOfYear(d.start_date);
    if (intent === "create") {
      const { data: plan, error } = await supabase.from("financial_plans").insert({ ...d, user_id: user.id }).select("id").single();
      if (error) return failDb(error, intent);
      throw redirect(`/planning/${plan.id}`);
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid plan");
    const { error } = await supabase.from("financial_plans").update(d).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Plan updated", { intent });
  }
  if (intent === "delete") {
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid plan");
    const { error } = await supabase.rpc("delete_financial_plan", { p_plan: id.data });
    if (error) return failDb(error, intent);
    return ok("Plan deleted", { intent });
  }
  throw data("Unknown action", { status: 400 });
}

export default function Planning({ loaderData }: Route.ComponentProps) {
  const { plans, summary, assumptions, projection, endBalance } = loaderData;
  const { profile } = useAppData();
  const { money, date } = useFormat();
  const submit = useSubmit();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<FinancialPlanRow | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title="Financial planning"
        description="Plan income, expenses, purchases and milestones — then compare with what actually happened."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New plan
          </Button>
        }
      />

      {plans.length === 0 ? (
        <Card className="mb-4">
          <EmptyState
            icon={CalendarRange}
            title="No plans yet"
            description="Create a monthly or yearly plan with expected income, expenses, savings, purchases and milestones."
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> New plan
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => {
            const s = summary[p.id];
            const net = dec(s?.income ?? 0).minus(s?.outflow ?? 0).minus(s?.savings ?? 0);
            return (
              <div key={p.id} className="card-surface relative flex flex-col gap-4 p-5 transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/planning/${p.id}`} className="min-w-0 after:absolute after:inset-0">
                    <p className="truncate text-sm font-semibold">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {date(p.start_date)} – {date(p.end_date)}
                    </p>
                  </Link>
                  <div className="relative z-10 flex items-center gap-1">
                    <Badge tone={p.status === "active" ? "primary" : "neutral"}>{p.status}</Badge>
                    <Dropdown
                      label={`${p.name} actions`}
                      trigger={(tp) => (
                        <Button variant="ghost" size="icon-sm" aria-label={`${p.name} actions`} {...tp}>
                          <MoreHorizontal />
                        </Button>
                      )}
                    >
                      {(close) => (
                        <>
                          <DropdownItem icon={<Pencil />} onSelect={() => (close(), setEditing(p))}>
                            Edit
                          </DropdownItem>
                          <DropdownSeparator />
                          <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), setDeleting(p.id))}>
                            Delete
                          </DropdownItem>
                        </>
                      )}
                    </Dropdown>
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Income</dt>
                    <dd className="tabular font-medium text-success">{money(s?.income ?? 0)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Outflow</dt>
                    <dd className="tabular font-medium">{money(s?.outflow ?? 0)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Savings</dt>
                    <dd className="tabular font-medium">{money(s?.savings ?? 0)}</dd>
                  </div>
                </dl>
                <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>{s?.count ?? 0} planned items</span>
                  <span className={`tabular font-medium ${net.isNegative() ? "text-danger" : "text-foreground"}`}>Net {money(net)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <LineChartIcon className="size-4 text-primary" aria-hidden /> Balance projection <Badge tone="warning">Forecast</Badge>
            </span>
          }
          description={`Based on your assumptions below — not actual data. Values in ${profile.currency}.`}
        />
        <CardBody>
          <Form
            method="get"
            className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
            onChange={(e) => {
              const form = e.currentTarget;
              window.clearTimeout(Number(form.dataset.t));
              form.dataset.t = String(window.setTimeout(() => submit(form, { replace: true, preventScrollReset: true }), 350));
            }}
          >
            <Field label="Starting balance" hint="Current balance of your accounts">
              {(p) => <Input {...p} name="start" inputMode="decimal" className="tabular" defaultValue={assumptions.start} />}
            </Field>
            <Field label="Monthly income" hint="Default: recurring income">
              {(p) => <Input {...p} name="income" inputMode="decimal" className="tabular" defaultValue={assumptions.income} />}
            </Field>
            <Field label="Monthly expenses" hint="Default: recurring bills">
              {(p) => <Input {...p} name="expenses" inputMode="decimal" className="tabular" defaultValue={assumptions.expenses} />}
            </Field>
            <Field label="Annual growth (%)" hint="e.g. interest / returns">
              {(p) => <Input {...p} name="growth" inputMode="decimal" className="tabular" defaultValue={assumptions.growth} />}
            </Field>
            <Field label="Horizon">
              {(p) => (
                <Select {...p} name="months" defaultValue={assumptions.months}>
                  <option value="12">12 months</option>
                  <option value="24">2 years</option>
                  <option value="36">3 years</option>
                  <option value="60">5 years</option>
                </Select>
              )}
            </Field>
          </Form>
          <LinesChart
            data={projection}
            xKey="month"
            series={[
              { key: "balance", name: "Projected balance", dashed: true },
              { key: "contributions", name: "Without growth", color: "var(--muted-foreground)", dashed: true },
            ]}
            format={(v) => money(v)}
            compactFormat={(v) => money(v, undefined, { compact: true })}
            labelFormat={(m) => formatMonthLabel(m)}
            height={280}
          />
          <p className="mt-3 text-[13px] text-muted-foreground">
            Projected balance after {assumptions.months} months: <span className="tabular font-semibold text-foreground">{money(endBalance)}</span>
          </p>
        </CardBody>
      </Card>

      <PlanDialog key={`new-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <PlanDialog key={editing?.id ?? "edit"} open={!!editing} onClose={() => setEditing(null)} plan={editing} />
      <ConfirmAction
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete plan?"
        description="The plan and all its planned items are deleted. Actual transactions are not affected."
        fields={{ intent: "delete", id: deleting ?? "" }}
      />
    </>
  );
}
