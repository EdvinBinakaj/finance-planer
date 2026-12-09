import { useState } from "react";
import { useFetcher, data } from "react-router";
import { CalendarCheck2, CheckCircle2, MoreHorizontal, Pause, Pencil, Play, Plus, Repeat, SkipForward, Trash2, Zap } from "lucide-react";
import type { Route } from "./+types/recurring";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { FREQUENCIES, parseForm, RecurringSchema, uuid } from "~/lib/validation";
import type { RecurringPaymentRow } from "~/lib/database.types";
import { dec, sum, toMoneyString } from "~/lib/money";
import { addDays, today } from "~/lib/dates";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { Card, CardHeader } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select, Switch, Textarea } from "~/components/ui/input";
import { Dropdown, DropdownItem, DropdownSeparator } from "~/components/ui/dropdown";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { Segmented } from "~/components/ui/segmented";
import { CategoryBadge } from "~/components/finance";
import { cn } from "~/components/ui/cn";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.recurring");

/** Monthly equivalent factor (exact fractions, applied with Decimal). */
const PER_MONTH: Record<(typeof FREQUENCIES)[number], [number, number]> = {
  weekly: [52, 12],
  biweekly: [26, 12],
  monthly: [1, 1],
  quarterly: [1, 3],
  yearly: [1, 12],
};

export async function loader({ context }: Route.LoaderArgs) {
  const { data: rows, error } = await getSupabase(context).from("recurring_payments").select("*").order("next_due_date", { ascending: true, nullsFirst: false });
  if (error) loaderError(error, "recurring payments");
  return { items: rows ?? [] };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "create" || intent === "update") {
    const parsed = parseForm(RecurringSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const { next_due_date, ...rest } = parsed.data;
    const values = { ...rest, next_due_date: next_due_date ?? rest.start_date };
    if (intent === "create") {
      const { error } = await supabase.from("recurring_payments").insert({ ...values, user_id: user.id });
      if (error) return failDb(error, intent);
      return ok("recurring.msg.created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("recurring_payments").update(values).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("recurring.msg.updated", { intent });
  }

  if (intent === "run-due") {
    const { data: n, error } = await supabase.rpc("generate_my_recurring", { p_until: today() });
    if (error) return failDb(error, intent);
    return ok(n ? "recurring.msg.booked" : "recurring.msg.nothingDue", { intent, params: { count: n ?? 0 } });
  }

  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return fail("errors.notFound");
  const { data: item, error: getErr } = await supabase.from("recurring_payments").select("*").eq("id", id.data).maybeSingle();
  if (getErr || !item) return fail("errors.notFound", 404);

  if (intent === "toggle") {
    const { error } = await supabase.from("recurring_payments").update({ is_active: !item.is_active }).eq("id", item.id);
    if (error) return failDb(error, intent);
    return ok(item.is_active ? "recurring.msg.paused" : "recurring.msg.resumed", { intent });
  }

  if (intent === "record" || intent === "skip") {
    if (!item.next_due_date) return fail("recurring.msg.noDueDate");
    if (intent === "record") {
      // Unique (recurring_payment_id, transaction_date) makes this idempotent.
      const { error } = await supabase.from("transactions").insert({
        user_id: user.id,
        account_id: item.account_id,
        category_id: item.category_id,
        type: item.type,
        amount: item.amount,
        description: item.name,
        transaction_date: item.next_due_date,
        is_recurring: true,
        recurring_payment_id: item.id,
      });
      if (error && error.code !== "23505") return failDb(error, intent);
    }
    const { data: next, error: nErr } = await supabase.rpc("next_occurrence", { p_date: item.next_due_date, p_freq: item.frequency, p_anchor: item.start_date });
    if (nErr || !next) return failDb(nErr, intent);
    const ended = !!item.end_date && next > item.end_date;
    const { error } = await supabase.from("recurring_payments").update({ next_due_date: next, is_active: ended ? false : item.is_active }).eq("id", item.id);
    if (error) return failDb(error, intent);
    return ok(intent === "record" ? "recurring.msg.recorded" : "recurring.msg.skipped", { intent });
  }

  if (intent === "delete") {
    const { error } = await supabase.from("recurring_payments").delete().eq("id", item.id);
    if (error) return failDb(error, intent);
    return ok("recurring.msg.deleted", { intent });
  }
  throw data("errors.unknownAction", { status: 400 });
}

function RecurringDialog({ open, onClose, item }: { open: boolean; onClose: () => void; item?: RecurringPaymentRow | null }) {
  const { accounts, categories } = useAppData();
  const fetcher = useFetcher();
  const t = useT();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const [type, setType] = useState<"income" | "expense">(item?.type ?? "expense");
  const [auto, setAuto] = useState(item?.auto_create_transaction ?? true);
  const [active, setActive] = useState(item?.is_active ?? true);
  const editing = !!item;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? t("recurring.editTitle") : t("recurring.newTitle")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="recurring-form" loading={fetcher.state !== "idle"} disabled={!accounts.length}>
            {editing ? t("common.saveChanges") : t("common.create")}
          </Button>
        </>
      }
    >
      {!accounts.length ? (
        <p className="text-sm text-muted-foreground">{t("recurring.noAccounts")}</p>
      ) : (
        <fetcher.Form id="recurring-form" method="post" className="grid gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="intent" value={editing ? "update" : "create"} />
          {editing && <input type="hidden" name="id" value={item.id} />}
          <input type="hidden" name="type" value={type} />
          <div className="sm:col-span-2">
            <Segmented
              label={t("common.type")}
              value={type}
              onChange={setType}
              options={[
                { value: "expense", label: t("recurring.billType") },
                { value: "income", label: t("recurring.incomeType") },
              ]}
            />
          </div>
          <Field label={t("common.name")} error={errors.name} className="sm:col-span-2">
            {(p) => <Input {...p} name="name" defaultValue={item?.name} placeholder={t("recurring.namePlaceholder")} autoFocus />}
          </Field>
          <Field label={t("common.amount")} error={errors.amount}>
            {(p) => <Input {...p} name="amount" inputMode="decimal" className="tabular" defaultValue={item ? toMoneyString(item.amount) : ""} placeholder="0.00" />}
          </Field>
          <Field label={t("recurring.frequency")} error={errors.frequency}>
            {(p) => (
              <Select {...p} name="frequency" defaultValue={item?.frequency ?? "monthly"}>
                {FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {t(`frequencies.${f}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("common.account")} error={errors.account_id}>
            {(p) => (
              <Select {...p} name="account_id" defaultValue={item?.account_id ?? accounts[0]?.id}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("common.category")} error={errors.category_id}>
            {(p) => (
              <Select {...p} name="category_id" defaultValue={item?.category_id ?? ""} key={type}>
                <option value="">{t("common.uncategorized")}</option>
                {categories
                  .filter((c) => c.type === type)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <Field label={t("common.startDate")} error={errors.start_date}>
            {(p) => <Input {...p} type="date" name="start_date" defaultValue={item?.start_date ?? today()} />}
          </Field>
          <Field label={t("recurring.nextDueDate")} error={errors.next_due_date} hint={t("recurring.nextDueHint")}>
            {(p) => <Input {...p} type="date" name="next_due_date" defaultValue={item?.next_due_date ?? ""} />}
          </Field>
          <Field label={t("common.endDate")} error={errors.end_date} hint={t("common.optional")}>
            {(p) => <Input {...p} type="date" name="end_date" defaultValue={item?.end_date ?? ""} />}
          </Field>
          <Field label={t("recurring.remindDays")} error={errors.reminder_days}>
            {(p) => <Input {...p} type="number" min={0} max={60} name="reminder_days" defaultValue={item?.reminder_days ?? 3} />}
          </Field>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
            <div>
              <p className="text-[13px] font-medium">{t("recurring.autoCreate")}</p>
              <p className="text-xs text-muted-foreground">{t("recurring.autoCreateHint")}</p>
            </div>
            <Switch checked={auto} onChange={setAuto} name="auto_create_transaction" label={t("recurring.autoCreate")} />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
            <p className="text-[13px] font-medium">{t("statuses.active")}</p>
            <Switch checked={active} onChange={setActive} name="is_active" label={t("statuses.active")} />
          </div>
          <Field label={t("common.notes")} error={errors.notes} className="sm:col-span-2">
            {(p) => <Textarea {...p} name="notes" rows={2} defaultValue={item?.notes ?? ""} />}
          </Field>
        </fetcher.Form>
      )}
    </Dialog>
  );
}

function Row({ item, onEdit, onDelete }: { item: RecurringPaymentRow; onEdit: () => void; onDelete: () => void }) {
  const { accounts, categories } = useAppData();
  const { money, date, relative } = useFormat();
  const t = useT();
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const acc = accounts.find((a) => a.id === item.account_id);
  const cat = categories.find((c) => c.id === item.category_id);
  const now = today();
  const overdue = item.is_active && item.next_due_date && item.next_due_date < now;
  const soon = item.is_active && item.next_due_date && item.next_due_date <= addDays(now, item.reminder_days);
  const post = (intent: string) => fetcher.submit({ intent, id: item.id }, { method: "post" });
  return (
    <tr className={cn("border-b border-border last:border-0", !item.is_active && "opacity-60")}>
      <td className="py-3 pl-5">
        <div className="flex items-center gap-3">
          <span className={cn("flex size-8 items-center justify-center rounded-lg", item.type === "income" ? "bg-[color-mix(in_srgb,var(--success)_12%,transparent)] text-success" : "bg-accent text-accent-foreground")}>
            <Repeat className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium">{item.name}</p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {t(`frequencies.${item.frequency}`)}
              {item.auto_create_transaction && (
                <Badge tone="primary">
                  <Zap className="size-3" /> {t("recurring.auto")}
                </Badge>
              )}
              {!item.is_active && <Badge>{t("statuses.inactive")}</Badge>}
            </p>
          </div>
        </div>
      </td>
      <td className="py-3">
        <CategoryBadge category={cat} />
      </td>
      <td className="py-3 text-[13px] text-muted-foreground">{acc?.name ?? t("common.archivedAccount")}</td>
      <td className="py-3 text-[13px]">
        {item.next_due_date ? (
          <span className={cn(overdue ? "text-danger" : soon ? "text-warning" : "text-foreground")}>
            {date(item.next_due_date)}
            <span className="block text-xs text-muted-foreground">{relative(item.next_due_date)}</span>
          </span>
        ) : (
          "—"
        )}
      </td>
      <td className={cn("tabular py-3 text-right text-[13px] font-medium", item.type === "income" && "text-success")}>
        {item.type === "income" ? "+" : ""}
        {money(item.amount, acc?.currency)}
      </td>
      <td className="py-3 pr-5 text-right">
        <Dropdown
          label={t("common.actionsFor", { name: item.name })}
          trigger={(p) => (
            <Button variant="ghost" size="icon-sm" aria-label={t("common.actionsFor", { name: item.name })} {...p} loading={fetcher.state !== "idle"}>
              {fetcher.state === "idle" && <MoreHorizontal />}
            </Button>
          )}
        >
          {(close) => (
            <>
              {item.is_active && item.next_due_date && (
                <>
                  <DropdownItem icon={<CheckCircle2 />} onSelect={() => (close(), post("record"))}>
                    {item.type === "income" ? t("recurring.markReceived") : t("recurring.markPaid")}
                  </DropdownItem>
                  <DropdownItem icon={<SkipForward />} onSelect={() => (close(), post("skip"))}>
                    {t("recurring.skip")}
                  </DropdownItem>
                  <DropdownSeparator />
                </>
              )}
              <DropdownItem icon={<Pencil />} onSelect={() => (close(), onEdit())}>
                {t("common.edit")}
              </DropdownItem>
              <DropdownItem icon={item.is_active ? <Pause /> : <Play />} onSelect={() => (close(), post("toggle"))}>
                {item.is_active ? t("recurring.pause") : t("recurring.resume")}
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), onDelete())}>
                {t("common.delete")}
              </DropdownItem>
            </>
          )}
        </Dropdown>
      </td>
    </tr>
  );
}

export default function Recurring({ loaderData }: Route.ComponentProps) {
  const { items } = loaderData;
  const { profile, accounts } = useAppData();
  const { money } = useFormat();
  const runFetcher = useFetcher();
  const t = useT();
  useFetcherToast(runFetcher);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RecurringPaymentRow | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [filter, setFilter] = useState<"active" | "all" | "income" | "expense">("active");
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));

  const active = items.filter((i) => i.is_active && (currencyOf.get(i.account_id) ?? profile.currency) === profile.currency);
  const monthly = (type: "income" | "expense") =>
    sum(active.filter((i) => i.type === type).map((i) => dec(i.amount).times(PER_MONTH[i.frequency][0]).div(PER_MONTH[i.frequency][1]))).toDecimalPlaces(2);
  const monthlyOut = monthly("expense");
  const monthlyIn = monthly("income");
  const now = today();
  const dueSoon = items.filter((i) => i.is_active && i.type === "expense" && i.next_due_date && i.next_due_date <= addDays(now, 7));
  const overdueAuto = items.some((i) => i.is_active && i.auto_create_transaction && i.next_due_date && i.next_due_date <= now);

  const visible = items.filter((i) => (filter === "active" ? i.is_active : filter === "all" ? true : i.type === filter));

  return (
    <>
      <PageHeader
        title={t("nav.recurring")}
        description={t("recurring.description")}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => runFetcher.submit({ intent: "run-due" }, { method: "post" })}
              loading={runFetcher.state !== "idle"}
              title={t("recurring.bookDueHint")}
            >
              <CalendarCheck2 /> {t("recurring.bookDue")}
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus /> {t("common.new")}
            </Button>
          </>
        }
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("recurring.monthlyOut")} value={money(monthlyOut)} footer={<span>{t("recurring.perYear", { amount: money(monthlyOut.times(12)) })}</span>} />
        <StatCard label={t("recurring.monthlyIn")} value={money(monthlyIn)} />
        <StatCard label={t("recurring.activeSubs")} value={String(active.filter((i) => i.type === "expense").length)} footer={<span>{t("recurring.inactiveCount", { count: items.length - items.filter((i) => i.is_active).length })}</span>} />
        <StatCard label={t("recurring.dueIn7")} value={money(sum(dueSoon.map((i) => i.amount)))} footer={<span>{t("recurring.paymentCount", { count: dueSoon.length })}</span>} />
      </div>
      {overdueAuto && (
        <div className="mb-4 rounded-xl border border-border bg-accent/50 px-4 py-3 text-[13px] text-accent-foreground">
          {t("recurring.dueBanner")}
        </div>
      )}
      <Card className="overflow-hidden">
        <CardHeader
          title={t("recurring.allItems")}
          className="pb-4"
          action={
            <Segmented
              size="sm"
              label={t("common.filter")}
              value={filter}
              onChange={setFilter}
              options={[
                { value: "active", label: t("statuses.active") },
                { value: "expense", label: t("recurring.bills") },
                { value: "income", label: t("txTypes.income") },
                { value: "all", label: t("common.all") },
              ]}
            />
          }
        />
        {visible.length === 0 ? (
          <EmptyState
            icon={Repeat}
            title={t("common.nothingYet")}
            description={t("recurring.emptyText")}
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> {t("recurring.newTitle")}
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-y border-border text-left text-xs text-muted-foreground">
                  <th className="py-2.5 pl-5 font-medium">{t("common.name")}</th>
                  <th className="py-2.5 font-medium">{t("common.category")}</th>
                  <th className="py-2.5 font-medium">{t("common.account")}</th>
                  <th className="py-2.5 font-medium">{t("recurring.nextDue")}</th>
                  <th className="py-2.5 text-right font-medium">{t("common.amount")}</th>
                  <th className="w-14 py-2.5 pr-5" />
                </tr>
              </thead>
              <tbody>
                {visible.map((i) => (
                  <Row key={i.id} item={i} onEdit={() => setEditing(i)} onDelete={() => setDeleting(i.id)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <RecurringDialog key={`new-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <RecurringDialog key={editing?.id ?? "edit"} open={!!editing} onClose={() => setEditing(null)} item={editing} />
      <ConfirmAction
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("recurring.deleteTitle")}
        description={t("recurring.deleteText")}
        fields={{ intent: "delete", id: deleting ?? "" }}
      />
    </>
  );
}
