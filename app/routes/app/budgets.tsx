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
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.budgets");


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
      return ok("budgets.msg.created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("budgets").update(values).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("budgets.msg.updated", { intent });
  }
  if (intent === "delete") {
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("budgets").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("budgets.msg.deleted", { intent });
  }
  throw data("errors.unknownAction", { status: 400 });
}

function BudgetDialog({ open, onClose, budget }: { open: boolean; onClose: () => void; budget?: BudgetRow | null }) {
  const { categories, profile } = useAppData();
  const fetcher = useFetcher();
  const t = useT();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const [period, setPeriod] = useState<string>(budget?.period ?? "monthly");
  const editing = !!budget;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? t("budgets.editTitle") : t("budgets.newTitle")}
      description={t("budgets.formText", { currency: profile.currency })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="budget-form" loading={fetcher.state !== "idle"}>
            {editing ? t("common.saveChanges") : t("budgets.create")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="budget-form" method="post" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={budget.id} />}
        <Field label={t("common.name")} error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={budget?.name} placeholder={t("budgets.namePlaceholder")} autoFocus />}
        </Field>
        <Field label={t("common.category")} error={errors.category_id} hint={t("budgets.categoryHint")}>
          {(p) => (
            <Select {...p} name="category_id" defaultValue={budget?.category_id ?? ""}>
              <option value="">{t("budgets.allExpenses")}</option>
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
        <Field label={t("transactions.form.amountIn", { currency: profile.currency })} error={errors.amount}>
          {(p) => <Input {...p} name="amount" inputMode="decimal" className="tabular" defaultValue={budget ? toMoneyString(budget.amount) : ""} placeholder="0.00" />}
        </Field>
        <Field label={t("common.period")} error={errors.period}>
          {(p) => (
            <Select {...p} name="period" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {BUDGET_PERIODS.map((v) => (
                <option key={v} value={v}>
                  {t(`frequencies.${v}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("budgets.alertAt")} error={errors.alert_percentage}>
          {(p) => <Input {...p} name="alert_percentage" type="number" min={1} max={100} defaultValue={budget?.alert_percentage ?? 80} />}
        </Field>
        <Field label={t("common.startDate")} error={errors.start_date}>
          {(p) => <Input {...p} type="date" name="start_date" defaultValue={budget?.start_date ?? startOfMonth(today())} />}
        </Field>
        {period === "custom" && (
          <Field label={t("common.endDate")} error={errors.end_date}>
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
  const t = useT();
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
        title={t("nav.budgets")}
        description={t("budgets.description")}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> {t("budgets.new")}
          </Button>
        }
      />
      {budgets.length > 0 && (
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <StatCard label={t("budgets.budgeted")} value={money(totalBudget)} />
          <StatCard label={t("dashboard.spent")} value={money(totalSpent)} footer={<span>{t("budgets.ofTotal", { pct: Math.round(percent(totalSpent, totalBudget)) })}</span>} />
          <StatCard
            label={t("budgets.remaining")}
            value={<span className={totalBudget.minus(totalSpent).isNegative() ? "text-danger" : ""}>{money(totalBudget.minus(totalSpent))}</span>}
            footer={over ? <span className="text-danger">{t("budgets.overCount", { count: over })}</span> : <span>{t("budgets.allWithin")}</span>}
          />
        </div>
      )}
      {budgets.length === 0 ? (
        <Card>
          <EmptyState
            icon={Target}
            title={t("budgets.empty")}
            description={t("budgets.emptyText")}
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> {t("budgets.new")}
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
                      {b.category_id ? <CategoryBadge category={catById.get(b.category_id)} /> : <span className="text-[13px] text-muted-foreground">{t("budgets.allExpenses")}</span>}
                    </div>
                  </div>
                  <Dropdown
                    label={t("common.actionsFor", { name: b.name })}
                    trigger={(p) => (
                      <Button variant="ghost" size="icon-sm" aria-label={t("common.actionsFor", { name: b.name })} {...p}>
                        <MoreHorizontal />
                      </Button>
                    )}
                  >
                    {(close) => (
                      <>
                        <DropdownItem icon={<Pencil />} onSelect={() => (close(), setEditing(b))}>
                          {t("common.edit")}
                        </DropdownItem>
                        <DropdownItem icon={<History />} onSelect={() => (close(), navigate(`?history=${b.id}`, { preventScrollReset: true }))}>
                          {t("budgets.viewHistory")}
                        </DropdownItem>
                        <DropdownSeparator />
                        <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), setDeleting(b.id))}>
                          {t("common.delete")}
                        </DropdownItem>
                      </>
                    )}
                  </Dropdown>
                </div>
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="tabular text-xl font-semibold tracking-tight">{money(b.spent)}</span>
                    <span className="tabular text-[13px] text-muted-foreground">{t("budgets.ofAmount", { amount: money(b.amount) })}</span>
                  </div>
                  <Progress value={pct} tone={state} className="mt-2" label={t("budgets.usedLabel", { name: b.name })} />
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className={cn("tabular font-medium", remaining.isNegative() ? "text-danger" : "text-muted-foreground")}>
                      {remaining.isNegative() ? t("budgets.over", { amount: money(remaining.abs()) }) : t("budgets.left", { amount: money(remaining) })}
                    </span>
                    <span className="tabular text-muted-foreground">{Math.round(pct)}%</span>
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Badge>{t(`frequencies.${b.period}`)}</Badge>
                    {b.window_start && `${date(b.window_start)} – ${date(b.window_end)}`}
                  </span>
                  {state !== "primary" && (
                    <span className={cn("flex items-center gap-1 font-medium", state === "danger" ? "text-danger" : "text-warning")}>
                      <AlertTriangle className="size-3.5" aria-hidden />
                      {state === "danger" ? t("budgets.exceeded") : t("budgets.nearLimit")}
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
        title={t("budgets.deleteTitle")}
        description={t("budgets.deleteText")}
        fields={{ intent: "delete", id: deleting ?? "" }}
      />
      <Dialog
        open={!!historyBudget && !!history}
        onClose={() => {
          const n = new URLSearchParams(params);
          n.delete("history");
          navigate(`?${n}`, { preventScrollReset: true, replace: true });
        }}
        title={t("budgets.historyTitle", { name: historyBudget?.name ?? "" })}
        description={t("budgets.historyText")}
        size="lg"
      >
        {history && history.length > 0 ? (
          <>
            <BarsChart
              data={history.map((h) => ({ period: h.window_start, spent: toChartNumber(h.spent), budget: toChartNumber(h.budget_amount) }))}
              xKey="period"
              series={[
                { key: "spent", name: t("dashboard.spent") },
                { key: "budget", name: t("budgets.budget"), color: "var(--muted-foreground)" },
              ]}
              format={(v) => money(v)}
              compactFormat={(v) => money(v, undefined, { compact: true })}
              labelFormat={(v) => date(v)}
            />
            <table className="mt-4 w-full text-[13px]">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 font-medium">{t("common.period")}</th>
                  <th className="py-1.5 text-right font-medium">{t("dashboard.spent")}</th>
                  <th className="py-1.5 text-right font-medium">{t("budgets.budget")}</th>
                  <th className="py-1.5 text-right font-medium">{t("budgets.used")}</th>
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
          <p className="text-sm text-muted-foreground">{t("budgets.noHistory")}</p>
        )}
      </Dialog>
    </>
  );
}
