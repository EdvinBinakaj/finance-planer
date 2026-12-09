import { useState } from "react";
import { Link, useFetcher, data } from "react-router";
import { ArrowLeft, Flag, ListPlus, Pencil, Trash2 } from "lucide-react";
import type { Route } from "./+types/plan-detail";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, getProfile, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { parseForm, PLANNED_TYPES, PlannedItemSchema, uuid } from "~/lib/validation";
import type { PlannedTransactionRow } from "~/lib/database.types";
import { dec, sum, toChartNumber, toMoneyString } from "~/lib/money";
import { monthRange } from "~/lib/dates";
import { pageTitle } from "~/lib/meta";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select, Textarea } from "~/components/ui/input";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { BarsChart, LinesChart } from "~/components/charts";
import { CategoryBadge } from "~/components/finance";
import { PlanDialog } from "~/components/forms/plan-form";
import { cn } from "~/components/ui/cn";
import { useT } from "~/hooks/use-i18n";

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  loaderData?.plan.name ? [{ title: `${loaderData.plan.name} — Ledgerly` }] : pageTitle(matches, "nav.planning");


export async function loader({ params, context }: Route.LoaderArgs) {
  const id = uuid.safeParse(params.planId);
  if (!id.success) throw data("errors.planNotFound", { status: 404 });
  const supabase = getSupabase(context);
  const { data: plan, error } = await supabase.from("financial_plans").select("*").eq("id", id.data).maybeSingle();
  if (error) loaderError(error, "plan");
  if (!plan) throw data("errors.planNotFound", { status: 404 });
  const end = plan.end_date ?? plan.start_date;
  const { profile } = await getProfile(supabase, getUser(context).id);
  const [items, flow, contributions] = await Promise.all([
    supabase.from("planned_transactions").select("*").eq("plan_id", plan.id).order("planned_date"),
    supabase.rpc("cashflow_by_month", { p_start: plan.start_date, p_end: end }),
    supabase.from("savings_contributions").select("amount,contribution_date").gte("contribution_date", plan.start_date).lte("contribution_date", end),
  ]);
  if (items.error) loaderError(items.error, "planned items");
  if (flow.error) loaderError(flow.error, "actuals");
  if (contributions.error) loaderError(contributions.error, "savings");

  const flowBase = (flow.data ?? []).filter((f) => f.currency === profile.currency);
  const months = monthRange(plan.start_date, end);
  const live = (items.data ?? []).filter((i) => i.status !== "cancelled");
  const plannedOf = (types: string[], m?: string) => sum(live.filter((i) => types.includes(i.type) && (!m || i.planned_date.startsWith(m))).map((i) => i.amount));
  const actualIncome = (m?: string) => sum(flowBase.filter((f) => !m || f.month.startsWith(m)).map((f) => f.income));
  const actualExpense = (m?: string) => sum(flowBase.filter((f) => !m || f.month.startsWith(m)).map((f) => f.expense));
  const actualSavings = (m?: string) => sum((contributions.data ?? []).filter((c) => !m || c.contribution_date.startsWith(m)).map((c) => c.amount));

  return {
    plan,
    items: items.data ?? [],
    comparison: {
      income: { planned: plannedOf(["income"]).toFixed(2), actual: actualIncome().toFixed(2) },
      expenses: { planned: plannedOf(["expense", "purchase"]).toFixed(2), actual: actualExpense().toFixed(2) },
      savings: { planned: plannedOf(["savings"]).toFixed(2), actual: actualSavings().toFixed(2) },
    },
    monthly: months.map((m) => ({
      month: m,
      plannedNet: toChartNumber(plannedOf(["income"], m).minus(plannedOf(["expense", "purchase", "savings"], m))),
      actualNet: toChartNumber(actualIncome(m).minus(actualExpense(m))),
    })),
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));
  if (intent === "create-item" || intent === "update-item") {
    form.set("plan_id", params.planId);
    const parsed = parseForm(PlannedItemSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    if (intent === "create-item") {
      const { error } = await supabase.from("planned_transactions").insert({ ...parsed.data, user_id: user.id });
      if (error) return failDb(error, intent);
      return ok("planning.msg.itemAdded", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("planned_transactions").update(parsed.data).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("planning.msg.itemUpdated", { intent });
  }
  if (intent === "status-item") {
    const id = uuid.safeParse(form.get("id"));
    const status = str(form.get("status"));
    if (!id.success || !["planned", "completed", "cancelled"].includes(status)) return fail("errors.generic");
    const { error } = await supabase.from("planned_transactions").update({ status: status as PlannedTransactionRow["status"] }).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok(undefined, { intent });
  }
  if (intent === "delete-item") {
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("planned_transactions").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("planning.msg.itemDeleted", { intent });
  }
  throw data("errors.unknownAction", { status: 400 });
}

function ItemDialog({ open, onClose, item, plan }: { open: boolean; onClose: () => void; item?: PlannedTransactionRow | null; plan: { start_date: string } }) {
  const t = useT();
  const { categories, accounts } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const [type, setType] = useState<(typeof PLANNED_TYPES)[number]>(item?.type ?? "expense");
  const editing = !!item;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? t("planning.item.editTitle") : t("planning.item.newTitle")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="item-form" loading={fetcher.state !== "idle"}>
            {editing ? t("common.save") : t("planning.item.add")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="item-form" method="post" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update-item" : "create-item"} />
        {editing && <input type="hidden" name="id" value={item.id} />}
        {editing && <input type="hidden" name="status" value={item.status} />}
        <Field label={t("common.type")} error={errors.type}>
          {(p) => (
            <Select {...p} name="type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              {PLANNED_TYPES.map((pt) => (
                <option key={pt} value={pt}>
                  {t(`planning.itemTypes.${pt}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("common.date")} error={errors.planned_date}>
          {(p) => <Input {...p} type="date" name="planned_date" defaultValue={item?.planned_date ?? plan.start_date} />}
        </Field>
        <Field label={t("common.title")} error={errors.title} className="sm:col-span-2">
          {(p) => <Input {...p} name="title" defaultValue={item?.title} placeholder={type === "milestone" ? "e.g. Emergency fund complete" : "e.g. New laptop"} autoFocus />}
        </Field>
        <Field label={type === "milestone" ? t("planning.item.targetOptional") : t("common.amount")} error={errors.amount}>
          {(p) => <Input {...p} name="amount" inputMode="decimal" className="tabular" defaultValue={item ? toMoneyString(item.amount) : type === "milestone" ? "0" : ""} />}
        </Field>
        {(type === "income" || type === "expense" || type === "purchase") && (
          <Field label={t("common.category")} error={errors.category_id}>
            {(p) => (
              <Select {...p} name="category_id" defaultValue={item?.category_id ?? ""}>
                <option value="">{t("common.none")}</option>
                {categories
                  .filter((c) => c.type === (type === "income" ? "income" : "expense"))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        )}
        {type !== "milestone" && (
          <Field label={t("common.account")} error={errors.account_id}>
            {(p) => (
              <Select {...p} name="account_id" defaultValue={item?.account_id ?? ""}>
                <option value="">{t("common.any")}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={t("common.notes")} error={errors.notes} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="notes" rows={2} defaultValue={item?.notes ?? ""} />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

function ItemRow({ item, onEdit }: { item: PlannedTransactionRow; onEdit: () => void }) {
  const t = useT();
  const { categories } = useAppData();
  const { money, date } = useFormat();
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const done = item.status === "completed";
  const cancelled = item.status === "cancelled";
  return (
    <tr className={cn("border-b border-border last:border-0", cancelled && "opacity-50")}>
      <td className="py-2.5 pl-5">
        <input
          type="checkbox"
          checked={done}
          aria-label={t("planning.item.markDone", { name: item.title })}
          className="size-4 cursor-pointer accent-[var(--primary)]"
          onChange={() => fetcher.submit({ intent: "status-item", id: item.id, status: done ? "planned" : "completed" }, { method: "post" })}
        />
      </td>
      <td className="py-2.5">
        <p className={cn("text-[13px] font-medium", done && "line-through text-muted-foreground")}>
          {item.type === "milestone" && <Flag className="mr-1.5 inline size-3.5 text-primary" aria-hidden />}
          {item.title}
        </p>
        {item.notes && <p className="max-w-xs truncate text-xs text-muted-foreground">{item.notes}</p>}
      </td>
      <td className="py-2.5">
        <Badge tone={item.type === "income" ? "success" : item.type === "milestone" ? "primary" : "neutral"}>{t(`planning.itemTypes.${item.type}`)}</Badge>
      </td>
      <td className="py-2.5">{item.category_id ? <CategoryBadge category={categories.find((c) => c.id === item.category_id)} /> : <span className="text-xs text-muted-foreground">—</span>}</td>
      <td className="tabular py-2.5 text-[13px] text-muted-foreground">{date(item.planned_date)}</td>
      <td className={cn("tabular py-2.5 text-right text-[13px] font-medium", item.type === "income" && "text-success")}>{dec(item.amount).isZero() && item.type === "milestone" ? "—" : money(item.amount)}</td>
      <td className="py-2.5 pr-5 text-right">
        <div className="flex justify-end gap-0.5">
          <Button size="icon-sm" variant="ghost" aria-label={t("common.editItem", { name: item.title })} onClick={onEdit}>
            <Pencil />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={cancelled ? t("planning.item.restoreNamed", { name: item.title }) : t("planning.item.cancelNamed", { name: item.title })}
            title={cancelled ? t("common.restore") : t("planning.item.cancel")}
            onClick={() => fetcher.submit({ intent: "status-item", id: item.id, status: cancelled ? "planned" : "cancelled" }, { method: "post" })}
          >
            <span className="text-xs">{cancelled ? "↺" : "⊘"}</span>
          </Button>
          <ConfirmAction
            title={t("planning.item.deleteTitle")}
            description={t("planning.item.deleteText", { name: item.title })}
            fields={{ intent: "delete-item", id: item.id }}
            trigger={(open) => (
              <Button size="icon-sm" variant="ghost" aria-label={t("common.deleteItem", { name: item.title })} onClick={open}>
                <Trash2 />
              </Button>
            )}
          />
        </div>
      </td>
    </tr>
  );
}

export default function PlanDetail({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { plan, items, comparison, monthly } = loaderData;
  const { profile } = useAppData();
  const { money, date, month } = useFormat();
  const [adding, setAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<PlannedTransactionRow | null>(null);
  const [editingPlan, setEditingPlan] = useState(false);
  const rows = [
    { metric: t("txTypes.income"), planned: toChartNumber(comparison.income.planned), actual: toChartNumber(comparison.income.actual) },
    { metric: t("dashboard.expenses"), planned: toChartNumber(comparison.expenses.planned), actual: toChartNumber(comparison.expenses.actual) },
    { metric: t("planning.savings"), planned: toChartNumber(comparison.savings.planned), actual: toChartNumber(comparison.savings.actual) },
  ];
  const milestones = items.filter((i) => i.type === "milestone");

  return (
    <>
      <Link to="/planning" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> {t("nav.planning")}
      </Link>
      <PageHeader
        title={plan.name}
        description={
          <>
            {date(plan.start_date)} – {date(plan.end_date)} · {t("planning.planOfType", { type: t(`planning.types.${plan.plan_type}`) })}
            {plan.description && <span className="mt-1 block">{plan.description}</span>}
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setEditingPlan(true)}>
              <Pencil /> {t("planning.form.editTitle")}
            </Button>
            <Button onClick={() => setAdding(true)}>
              <ListPlus /> {t("planning.item.add")}
            </Button>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        {(
          [
            [t("txTypes.income"), comparison.income, false],
            [t("planning.expensesPurchases"), comparison.expenses, true],
            [t("planning.savings"), comparison.savings, false],
          ] as const
        ).map(([label, c, inverse]) => {
          const diff = dec(c.actual).minus(c.planned);
          const good = inverse ? diff.lte(0) : diff.gte(0);
          return (
            <div key={label} className="card-surface p-5">
              <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">{t("planning.planned")}</p>
                  <p className="tabular text-lg font-semibold">{money(c.planned)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("planning.actual")}</p>
                  <p className="tabular text-lg font-semibold">{money(c.actual)}</p>
                </div>
              </div>
              <p className={cn("tabular mt-2 text-xs font-medium", good ? "text-success" : "text-danger")}>
                {diff.gte(0) ? "+" : "−"}
                {t("planning.vsPlan", { amount: money(diff.abs()) })}
              </p>
            </div>
          );
        })}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title={t("planning.plannedVsActual")} description={t("planning.plannedVsActualText", { currency: profile.currency })} />
          <CardBody>
            <BarsChart
              data={rows}
              xKey="metric"
              series={[
                { key: "planned", name: t("planning.planned"), color: "var(--muted-foreground)" },
                { key: "actual", name: t("planning.actual") },
              ]}
              format={(v) => money(v)}
              compactFormat={(v) => money(v, undefined, { compact: true })}
              height={240}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("planning.cashFlowTitle")} description={t("planning.cashFlowText")} />
          <CardBody>
            <LinesChart
              data={monthly}
              xKey="month"
              series={[
                { key: "plannedNet", name: t("planning.plannedNet"), dashed: true, color: "var(--muted-foreground)" },
                { key: "actualNet", name: t("planning.actualNet") },
              ]}
              format={(v) => money(v)}
              compactFormat={(v) => money(v, undefined, { compact: true })}
              labelFormat={(m) => month(m)}
              height={240}
            />
          </CardBody>
        </Card>
      </div>

      {milestones.length > 0 && (
        <Card className="mt-4">
          <CardHeader title={t("planning.milestones")} />
          <CardBody className="flex flex-wrap gap-3">
            {milestones.map((m) => (
              <div key={m.id} className={cn("flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13px]", m.status === "completed" && "border-[color-mix(in_srgb,var(--success)_40%,transparent)]")}>
                <Flag className={cn("size-4", m.status === "completed" ? "text-success" : "text-primary")} aria-hidden />
                <span className="font-medium">{m.title}</span>
                <span className="text-xs text-muted-foreground">{date(m.planned_date)}</span>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      <Card className="mt-4 overflow-hidden">
        <CardHeader title={t("planning.items")} className="pb-4" />
        {items.length === 0 ? (
          <EmptyState
            icon={ListPlus}
            title={t("planning.noItems")}
            description={t("planning.noItemsText")}
            action={
              <Button onClick={() => setAdding(true)}>
                <ListPlus /> {t("planning.item.add")}
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-y border-border text-left text-xs text-muted-foreground">
                  <th className="w-10 py-2.5 pl-5" />
                  <th className="py-2.5 font-medium">{t("planning.item.item")}</th>
                  <th className="py-2.5 font-medium">{t("common.type")}</th>
                  <th className="py-2.5 font-medium">{t("common.category")}</th>
                  <th className="py-2.5 font-medium">{t("common.date")}</th>
                  <th className="py-2.5 text-right font-medium">{t("common.amount")}</th>
                  <th className="w-28 py-2.5 pr-5" />
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <ItemRow key={i.id} item={i} onEdit={() => setEditingItem(i)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ItemDialog key={`new-${adding}`} open={adding} onClose={() => setAdding(false)} plan={plan} />
      <ItemDialog key={editingItem?.id ?? "edit"} open={!!editingItem} onClose={() => setEditingItem(null)} item={editingItem} plan={plan} />
      <PlanDialog key={`plan-${editingPlan}`} open={editingPlan} onClose={() => setEditingPlan(false)} plan={plan} action="/planning" />
    </>
  );
}
