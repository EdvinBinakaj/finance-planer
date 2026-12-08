import { useState } from "react";
import { useFetcher, useNavigate, useSearchParams, data } from "react-router";
import { AlertTriangle, History, MoreHorizontal, Pencil, Plus, Target, Trash2 } from "lucide-react";
import type { Route } from "./+types/budgets";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { BUDGET_PERIODS, BudgetSchema, parseForm, uuid } from "~/lib/validation";
import type { BudgetRow } from "~/lib/database.types";
import { dec, percent, sum, toChartNumber, toMoneyString } from "~/lib/money";
import { startOfMonth, today } from "~/lib/dates";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { Progress } from "~/components/ui/progress";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select } from "~/components/ui/input";
import { Dropdown, DropdownItem, DropdownSeparator } from "~/components/ui/dropdown";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { CategoryBadge } from "~/components/finance";
import { BarsChart } from "~/components/charts";
import { cn } from "~/components/ui/cn";

export const meta: Route.MetaFunction = () => [{ title: "Budgets — Ledgerly" }];

const PERIOD_LABEL: Record<(typeof BUDGET_PERIODS)[number], string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
  custom: "Custom",
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const historyId = new URL(request.url).searchParams.get("history");
  const [budgets, progress] = await Promise.all([
    supabase.from("budgets").select("*").order("created_at"),
    supabase.rpc("budget_progress", { p_on: today() }),
  ]);
  if (budgets.error) loaderError(budgets.error, "budgets");
  if (progress.error) loaderError(progress.error, "budget progress");
  let history: { window_start: string; window_end: string; spent: string; budget_amount: string }[] | null = null;
  if (historyId && uuid.safeParse(historyId).success) {
    const h = await supabase.rpc("budget_history", { p_budget: historyId, p_periods: 6 });
    if (h.error) loaderError(h.error, "budget history");
    history = (h.data ?? []).map((r) => ({ ...r, spent: toMoneyString(r.spent), budget_amount: toMoneyString(r.budget_amount) }));
  }
  const map = new Map((progress.data ?? []).map((p) => [p.budget_id, p]));
  return {
    budgets: (budgets.data ?? []).map((b) => {
      const p = map.get(b.id);
      return { ...b, amount: toMoneyString(b.amount), spent: toMoneyString(p?.spent ?? 0), window_start: p?.window_start ?? b.start_date, window_end: p?.window_end ?? b.end_date };
    }),
    historyId: history ? historyId : null,
    history,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));
  if (intent === "create" || intent === "update") {
    const parsed = parseForm(BudgetSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const values = parsed.data;
    if (intent === "create") {
      const { error } = await supabase.from("budgets").insert({ ...values, user_id: user.id });
      if (error) return failDb(error, intent);
      return ok("Budget created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid budget");
    const { error } = await supabase.from("budgets").update(values).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Budget updated", { intent });
  }
  if (intent === "delete") {
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid budget");
    const { error } = await supabase.from("budgets").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Budget deleted", { intent });
  }
  throw data("Unknown action", { status: 400 });
}

function BudgetDialog({ open, onClose, budget }: { open: boolean; onClose: () => void; budget?: BudgetRow | null }) {
  const { categories, profile } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const [period, setPeriod] = useState<string>(budget?.period ?? "monthly");
  const editing = !!budget;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Edit budget" : "New budget"}
      description={`Spending is calculated from your expense transactions in ${profile.currency}.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="budget-form" loading={fetcher.state !== "idle"}>
            {editing ? "Save changes" : "Create budget"}
          </Button>
        </>
      }
    >
      <fetcher.Form id="budget-form" method="post" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={budget.id} />}
        <Field label="Name" error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={budget?.name} placeholder="e.g. Groceries" autoFocus />}
        </Field>
        <Field label="Category" error={errors.category_id} hint="Leave empty to budget all expenses.">
          {(p) => (
            <Select {...p} name="category_id" defaultValue={budget?.category_id ?? ""}>
              <option value="">All expenses</option>
              {categories
                .filter((c) => c.type === "expense")
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label={`Amount (${profile.currency})`} error={errors.amount}>
          {(p) => <Input {...p} name="amount" inputMode="decimal" className="tabular" defaultValue={budget ? toMoneyString(budget.amount) : ""} placeholder="0.00" />}
        </Field>
        <Field label="Period" error={errors.period}>
          {(p) => (
            <Select {...p} name="period" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {BUDGET_PERIODS.map((v) => (
                <option key={v} value={v}>
                  {PERIOD_LABEL[v]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Alert at (%)" error={errors.alert_percentage}>
          {(p) => <Input {...p} name="alert_percentage" type="number" min={1} max={100} defaultValue={budget?.alert_percentage ?? 80} />}
        </Field>
        <Field label="Start date" error={errors.start_date}>
          {(p) => <Input {...p} type="date" name="start_date" defaultValue={budget?.start_date ?? startOfMonth(today())} />}
        </Field>
        {period === "custom" && (
          <Field label="End date" error={errors.end_date}>
            {(p) => <Input {...p} type="date" name="end_date" defaultValue={budget?.end_date ?? ""} />}
          </Field>
        )}
      </fetcher.Form>
    </Dialog>
  );
}

export default function Budgets({ loaderData }: Route.ComponentProps) {
  const { budgets, history, historyId } = loaderData;
  const { categories } = useAppData();
  const { money, date } = useFormat();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<BudgetRow | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const totalBudget = sum(budgets.map((b) => b.amount));
  const totalSpent = sum(budgets.map((b) => b.spent));
  const over = budgets.filter((b) => dec(b.spent).gt(b.amount)).length;
  const historyBudget = budgets.find((b) => b.id === historyId);

  return (
    <>
      <PageHeader
        title="Budgets"
        description="Spending limits per period, tracked against your actual expenses."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New budget
          </Button>
        }
      />
      {budgets.length > 0 && (
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <StatCard label="Budgeted (current periods)" value={money(totalBudget)} />
          <StatCard label="Spent" value={money(totalSpent)} footer={<span>{Math.round(percent(totalSpent, totalBudget))}% of total</span>} />
          <StatCard
            label="Remaining"
            value={<span className={totalBudget.minus(totalSpent).isNegative() ? "text-danger" : ""}>{money(totalBudget.minus(totalSpent))}</span>}
            footer={over ? <span className="text-danger">{over} over budget</span> : <span>All within limits</span>}
          />
        </div>
      )}
      {budgets.length === 0 ? (
        <Card>
          <EmptyState
            icon={Target}
            title="No budgets yet"
            description="Set a weekly, monthly, quarterly or yearly limit for a category, or for all your spending."
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> New budget
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {budgets.map((b) => {
            const pct = percent(b.spent, b.amount);
            const remaining = dec(b.amount).minus(b.spent);
            const state = pct >= 100 ? "danger" : pct >= b.alert_percentage ? "warning" : "primary";
            return (
              <div key={b.id} className="card-surface flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{b.name}</p>
                    <div className="mt-1 flex items-center gap-2">
                      {b.category_id ? <CategoryBadge category={catById.get(b.category_id)} /> : <span className="text-[13px] text-muted-foreground">All expenses</span>}
                    </div>
                  </div>
                  <Dropdown
                    label={`${b.name} actions`}
                    trigger={(p) => (
                      <Button variant="ghost" size="icon-sm" aria-label={`${b.name} actions`} {...p}>
                        <MoreHorizontal />
                      </Button>
                    )}
                  >
                    {(close) => (
                      <>
                        <DropdownItem icon={<Pencil />} onSelect={() => (close(), setEditing(b))}>
                          Edit
                        </DropdownItem>
                        <DropdownItem icon={<History />} onSelect={() => (close(), navigate(`?history=${b.id}`, { preventScrollReset: true }))}>
                          View history
                        </DropdownItem>
                        <DropdownSeparator />
                        <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), setDeleting(b.id))}>
                          Delete
                        </DropdownItem>
                      </>
                    )}
                  </Dropdown>
                </div>
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="tabular text-xl font-semibold tracking-tight">{money(b.spent)}</span>
                    <span className="tabular text-[13px] text-muted-foreground">of {money(b.amount)}</span>
                  </div>
                  <Progress value={pct} tone={state} className="mt-2" label={`${b.name} budget used`} />
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className={cn("tabular font-medium", remaining.isNegative() ? "text-danger" : "text-muted-foreground")}>
                      {remaining.isNegative() ? `${money(remaining.abs())} over` : `${money(remaining)} left`}
                    </span>
                    <span className="tabular text-muted-foreground">{Math.round(pct)}%</span>
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Badge>{PERIOD_LABEL[b.period]}</Badge>
                    {b.window_start && `${date(b.window_start)} – ${date(b.window_end)}`}
                  </span>
                  {state !== "primary" && (
                    <span className={cn("flex items-center gap-1 font-medium", state === "danger" ? "text-danger" : "text-warning")}>
                      <AlertTriangle className="size-3.5" aria-hidden />
                      {state === "danger" ? "Exceeded" : "Near limit"}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BudgetDialog key={`new-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <BudgetDialog key={editing?.id ?? "edit"} open={!!editing} onClose={() => setEditing(null)} budget={editing} />
      <ConfirmAction
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete budget?"
        description="The budget is removed. Your transactions are not affected."
        fields={{ intent: "delete", id: deleting ?? "" }}
      />
      <Dialog
        open={!!historyBudget && !!history}
        onClose={() => {
          const n = new URLSearchParams(params);
          n.delete("history");
          navigate(`?${n}`, { preventScrollReset: true, replace: true });
        }}
        title={`${historyBudget?.name ?? "Budget"} — history`}
        description="Spending in recent periods compared with the budget"
        size="lg"
      >
        {history && history.length > 0 ? (
          <>
            <BarsChart
              data={history.map((h) => ({ period: h.window_start, spent: toChartNumber(h.spent), budget: toChartNumber(h.budget_amount) }))}
              xKey="period"
              series={[
                { key: "spent", name: "Spent" },
                { key: "budget", name: "Budget", color: "var(--muted-foreground)" },
              ]}
              format={(v) => money(v)}
              compactFormat={(v) => money(v, undefined, { compact: true })}
              labelFormat={(v) => date(v)}
            />
            <table className="mt-4 w-full text-[13px]">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 font-medium">Period</th>
                  <th className="py-1.5 text-right font-medium">Spent</th>
                  <th className="py-1.5 text-right font-medium">Budget</th>
                  <th className="py-1.5 text-right font-medium">Used</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.window_start} className="border-t border-border">
                    <td className="py-1.5">
                      {date(h.window_start)} – {date(h.window_end)}
                    </td>
                    <td className="tabular py-1.5 text-right">{money(h.spent)}</td>
                    <td className="tabular py-1.5 text-right text-muted-foreground">{money(h.budget_amount)}</td>
                    <td className={cn("tabular py-1.5 text-right", dec(h.spent).gt(h.budget_amount) && "text-danger")}>{Math.round(percent(h.spent, h.budget_amount))}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No history available.</p>
        )}
      </Dialog>
    </>
  );
}
