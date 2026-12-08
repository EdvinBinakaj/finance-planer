import { useState } from "react";
import { useFetcher, useNavigate, useSearchParams, data } from "react-router";
import { CreditCard, History, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import type { Route } from "./+types/debts";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { DEBT_TYPES, DebtPaymentSchema, DebtSchema, parseForm, uuid } from "~/lib/validation";
import type { DebtRow } from "~/lib/database.types";
import { dec, percent, sum, toChartNumber, toMoneyString } from "~/lib/money";
import { addMonths, formatMonthLabel, today } from "~/lib/dates";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { Progress } from "~/components/ui/progress";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select, Textarea } from "~/components/ui/input";
import { Dropdown, DropdownItem, DropdownSeparator } from "~/components/ui/dropdown";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { BarsChart } from "~/components/charts";

export const meta: Route.MetaFunction = () => [{ title: "Debts & loans — Ledgerly" }];

const TYPE_LABEL: Record<(typeof DEBT_TYPES)[number], string> = {
  loan: "Loan",
  credit_card: "Credit card",
  mortgage: "Mortgage",
  student_loan: "Student loan",
  auto_loan: "Auto loan",
  personal: "Personal",
  other: "Other",
};

/** Months to pay off with a fixed monthly payment (estimate; null if the payment never covers interest). */
function payoffMonths(balance: number, annualRate: number, payment: number): number | null {
  if (balance <= 0) return 0;
  if (payment <= 0) return null;
  const r = annualRate / 100 / 12;
  if (r === 0) return Math.ceil(balance / payment);
  if (payment <= balance * r) return null;
  return Math.ceil(-Math.log(1 - (r * balance) / payment) / Math.log(1 + r));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const debtId = new URL(request.url).searchParams.get("debt");
  const { data: debts, error } = await supabase.from("debts").select("*").order("status").order("created_at");
  if (error) loaderError(error, "debts");
  let payments = null;
  if (debtId && uuid.safeParse(debtId).success) {
    const p = await supabase.from("debt_payments").select("*").eq("debt_id", debtId).order("payment_date", { ascending: false }).order("created_at", { ascending: false });
    if (p.error) loaderError(p.error, "payments");
    payments = p.data ?? [];
  }
  return { debts: debts ?? [], debtId: payments ? debtId : null, payments };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "create" || intent === "update") {
    const parsed = parseForm(DebtSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const { current_balance, ...d } = parsed.data;
    if (intent === "create") {
      // remaining_amount is derived by a trigger: original − paid_before_tracking − payments.
      const paidBefore = dec(d.original_amount).minus(current_balance).toFixed(2);
      const { error } = await supabase.from("debts").insert({ ...d, user_id: user.id, paid_before_tracking: paidBefore, remaining_amount: current_balance });
      if (error) return failDb(error, intent);
      return ok("Debt added", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid debt");
    const { data: pays } = await supabase.from("debt_payments").select("amount,interest_portion").eq("debt_id", id.data);
    const principalPaid = sum((pays ?? []).map((p) => dec(p.amount).minus(p.interest_portion)));
    const paidBefore = dec(d.original_amount).minus(current_balance).minus(principalPaid);
    if (paidBefore.isNegative()) return invalid({ current_balance: ["Balance is higher than the original amount minus recorded payments"] }, undefined, intent);
    const { error } = await supabase.from("debts").update({ ...d, paid_before_tracking: paidBefore.toFixed(2) }).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Debt updated", { intent });
  }

  if (intent === "payment") {
    const parsed = parseForm(DebtPaymentSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const p = parsed.data;
    if (dec(p.interest_portion).gt(p.amount)) return invalid({ interest_portion: ["Interest cannot exceed the payment"] }, undefined, intent);
    const { error } = await supabase.rpc("record_debt_payment", {
      p_debt: p.debt_id,
      p_amount: p.amount,
      p_date: p.payment_date,
      p_account: p.account_id ?? undefined,
      p_interest: p.interest_portion,
      p_notes: p.notes ?? undefined,
    });
    if (error) return failDb(error, intent);
    return ok(p.account_id ? "Payment recorded and booked as an expense" : "Payment recorded", { intent });
  }

  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return fail("Invalid id");
  if (intent === "delete-payment") {
    const { error } = await supabase.rpc("delete_debt_payment", { p_payment: id.data });
    if (error) return failDb(error, intent);
    return ok("Payment removed and balance restored", { intent });
  }
  if (intent === "delete") {
    const { error } = await supabase.rpc("delete_debt", { p_debt: id.data });
    if (error) return failDb(error, intent);
    return ok("Debt deleted", { intent });
  }
  throw data("Unknown action", { status: 400 });
}

function DebtDialog({ open, onClose, debt }: { open: boolean; onClose: () => void; debt?: DebtRow | null }) {
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const editing = !!debt;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Edit debt" : "Add debt or loan"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="debt-form" loading={fetcher.state !== "idle"}>
            {editing ? "Save changes" : "Add debt"}
          </Button>
        </>
      }
    >
      <fetcher.Form id="debt-form" method="post" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={debt.id} />}
        <Field label="Name" error={errors.name}>
          {(p) => <Input {...p} name="name" defaultValue={debt?.name} placeholder="e.g. Car loan" autoFocus />}
        </Field>
        <Field label="Type" error={errors.debt_type}>
          {(p) => (
            <Select {...p} name="debt_type" defaultValue={debt?.debt_type ?? "loan"}>
              {DEBT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Lender / creditor" error={errors.creditor}>
          {(p) => <Input {...p} name="creditor" defaultValue={debt?.creditor ?? ""} placeholder="Optional" />}
        </Field>
        <Field label="Original amount" error={errors.original_amount}>
          {(p) => <Input {...p} name="original_amount" inputMode="decimal" className="tabular" defaultValue={debt ? toMoneyString(debt.original_amount) : ""} />}
        </Field>
        <Field label="Current remaining balance" error={errors.current_balance} hint="Future payments reduce this automatically.">
          {(p) => <Input {...p} name="current_balance" inputMode="decimal" className="tabular" defaultValue={debt ? toMoneyString(debt.remaining_amount) : ""} />}
        </Field>
        <Field label="Interest rate (% per year)" error={errors.interest_rate}>
          {(p) => <Input {...p} name="interest_rate" inputMode="decimal" className="tabular" defaultValue={debt ? String(debt.interest_rate) : "0"} />}
        </Field>
        <Field label="Minimum monthly payment" error={errors.minimum_payment}>
          {(p) => <Input {...p} name="minimum_payment" inputMode="decimal" className="tabular" defaultValue={debt ? toMoneyString(debt.minimum_payment) : "0.00"} />}
        </Field>
        <Field label="Next payment due" error={errors.due_date}>
          {(p) => <Input {...p} type="date" name="due_date" defaultValue={debt?.due_date ?? ""} />}
        </Field>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="notes" rows={2} defaultValue={debt?.notes ?? ""} />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

function PaymentDialog({ debt, onClose }: { debt: DebtRow | null; onClose: () => void }) {
  const { accounts } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  if (!debt) return null;
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Record payment — ${debt.name}`}
      description="Paying from an account books one expense transaction. The debt balance is reduced exactly once by the principal."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="payment-form" loading={fetcher.state !== "idle"}>
            Record payment
          </Button>
        </>
      }
    >
      <fetcher.Form id="payment-form" method="post" className="grid gap-4" noValidate>
        <input type="hidden" name="intent" value="payment" />
        <input type="hidden" name="debt_id" value={debt.id} />
        <Field label="Payment amount" error={errors.amount}>
          {(p) => <Input {...p} name="amount" inputMode="decimal" className="tabular" defaultValue={dec(debt.minimum_payment).gt(0) ? toMoneyString(debt.minimum_payment) : ""} autoFocus />}
        </Field>
        <Field label="Of which interest" error={errors.interest_portion} hint="Interest doesn't reduce the principal.">
          {(p) => <Input {...p} name="interest_portion" inputMode="decimal" className="tabular" placeholder="0.00" />}
        </Field>
        <Field label="Date" error={errors.payment_date}>
          {(p) => <Input {...p} type="date" name="payment_date" defaultValue={today()} />}
        </Field>
        <Field label="Paid from account" error={errors.account_id}>
          {(p) => (
            <Select {...p} name="account_id" defaultValue={accounts[0]?.id ?? ""}>
              <option value="">Don't book a transaction</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Note" error={errors.notes}>
          {(p) => <Input {...p} name="notes" placeholder="Optional" />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

export default function Debts({ loaderData }: Route.ComponentProps) {
  const { debts, payments, debtId } = loaderData;
  const { accounts } = useAppData();
  const { money, date } = useFormat();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<DebtRow | null>(null);
  const [paying, setPaying] = useState<DebtRow | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const active = debts.filter((d) => d.status === "active");
  const totalRemaining = sum(active.map((d) => d.remaining_amount));
  const totalOriginal = sum(debts.map((d) => d.original_amount));
  const totalPaid = totalOriginal.minus(sum(debts.map((d) => d.remaining_amount)));
  const minMonthly = sum(active.map((d) => d.minimum_payment));
  const weightedRate = totalRemaining.gt(0) ? sum(active.map((d) => dec(d.remaining_amount).times(d.interest_rate))).div(totalRemaining) : dec(0);
  const historyDebt = debts.find((d) => d.id === debtId);
  const accName = new Map(accounts.map((a) => [a.id, a.name]));

  return (
    <>
      <PageHeader
        title="Debts & loans"
        description="Track balances, interest and repayments until you're debt-free."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> Add debt
          </Button>
        }
      />
      {debts.length === 0 ? (
        <Card>
          <EmptyState
            icon={CreditCard}
            title="No debts tracked"
            description="Add loans, credit cards or a mortgage to follow your payoff progress."
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> Add debt
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total remaining" value={money(totalRemaining)} footer={<span>{active.length} active</span>} />
            <StatCard label="Paid off so far" value={money(totalPaid)} footer={<span>{Math.round(percent(totalPaid, totalOriginal))}% of original</span>} />
            <StatCard label="Minimum payments" value={money(minMonthly)} footer={<span>per month</span>} />
            <StatCard label="Average interest" value={`${weightedRate.toDecimalPlaces(2).toString()}%`} footer={<span>weighted by balance</span>} />
          </div>
          <Card className="mb-4">
            <CardHeader title="Debt overview" description="Paid vs. remaining per debt" />
            <CardBody>
              <BarsChart
                stacked
                data={debts.map((d) => ({
                  name: d.name,
                  paid: toChartNumber(dec(d.original_amount).minus(d.remaining_amount)),
                  remaining: toChartNumber(d.remaining_amount),
                }))}
                xKey="name"
                series={[
                  { key: "paid", name: "Paid", color: "var(--chart-2)" },
                  { key: "remaining", name: "Remaining", color: "var(--chart-1)" },
                ]}
                format={(v) => money(v)}
                compactFormat={(v) => money(v, undefined, { compact: true })}
                height={220}
              />
            </CardBody>
          </Card>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {debts.map((d) => {
              const paid = dec(d.original_amount).minus(d.remaining_amount);
              const pct = percent(paid, d.original_amount);
              const months = payoffMonths(Number(d.remaining_amount), Number(d.interest_rate), Number(d.minimum_payment));
              return (
                <div key={d.id} className="card-surface flex flex-col gap-4 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{d.name}</p>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {TYPE_LABEL[d.debt_type]}
                        {d.creditor && ` · ${d.creditor}`}
                      </p>
                    </div>
                    <Dropdown
                      label={`${d.name} actions`}
                      trigger={(p) => (
                        <Button variant="ghost" size="icon-sm" aria-label={`${d.name} actions`} {...p}>
                          <MoreHorizontal />
                        </Button>
                      )}
                    >
                      {(close) => (
                        <>
                          <DropdownItem icon={<Pencil />} onSelect={() => (close(), setEditing(d))}>
                            Edit
                          </DropdownItem>
                          <DropdownItem icon={<History />} onSelect={() => (close(), navigate(`?debt=${d.id}`, { preventScrollReset: true }))}>
                            Repayment history
                          </DropdownItem>
                          <DropdownSeparator />
                          <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), setDeleting(d.id))}>
                            Delete
                          </DropdownItem>
                        </>
                      )}
                    </Dropdown>
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between">
                      <span className="tabular text-xl font-semibold tracking-tight">{money(d.remaining_amount)}</span>
                      <span className="tabular text-[13px] text-muted-foreground">of {money(d.original_amount)}</span>
                    </div>
                    <Progress value={pct} tone="success" className="mt-2" label={`${d.name} paid off`} />
                    <p className="tabular mt-2 text-xs text-muted-foreground">{Math.round(pct)}% paid off</p>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Interest</dt>
                      <dd className="tabular font-medium">{String(d.interest_rate)}%</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Minimum</dt>
                      <dd className="tabular font-medium">{money(d.minimum_payment)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Debt-free</dt>
                      <dd className="tabular font-medium">
                        {d.status === "paid_off" ? "Done" : months === null ? "—" : formatMonthLabel(addMonths(today(), months).slice(0, 7))}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-auto flex items-center justify-between border-t border-border pt-3">
                    {d.status === "paid_off" ? (
                      <Badge tone="success">Paid off</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">{d.due_date ? `Due ${date(d.due_date)}` : months === null && dec(d.minimum_payment).gt(0) ? "Payment below interest" : "Estimate at minimum payment"}</span>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setPaying(d)} disabled={d.status === "paid_off"}>
                      <Plus /> Payment
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <DebtDialog key={`new-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <DebtDialog key={editing?.id ?? "edit"} open={!!editing} onClose={() => setEditing(null)} debt={editing} />
      <PaymentDialog key={paying?.id ?? "none"} debt={paying} onClose={() => setPaying(null)} />
      <ConfirmAction
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete debt?"
        description="The debt and its repayment history are removed. Expense transactions already booked stay in your ledger."
        fields={{ intent: "delete", id: deleting ?? "" }}
      />
      <Dialog
        open={!!historyDebt && !!payments}
        onClose={() => {
          const n = new URLSearchParams(params);
          n.delete("debt");
          navigate(`?${n}`, { replace: true, preventScrollReset: true });
        }}
        title={`${historyDebt?.name ?? "Debt"} — repayments`}
        size="lg"
      >
        {payments && payments.length ? (
          <table className="w-full text-[13px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 font-medium">Date</th>
                <th className="py-1.5 font-medium">From</th>
                <th className="py-1.5 text-right font-medium">Amount</th>
                <th className="py-1.5 text-right font-medium">Interest</th>
                <th className="py-1.5 text-right font-medium">Principal</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="py-2">{date(p.payment_date)}</td>
                  <td className="py-2 text-muted-foreground">{p.account_id ? (accName.get(p.account_id) ?? "Account") : "—"}</td>
                  <td className="tabular py-2 text-right">{money(p.amount)}</td>
                  <td className="tabular py-2 text-right text-muted-foreground">{money(p.interest_portion)}</td>
                  <td className="tabular py-2 text-right font-medium">{money(dec(p.amount).minus(p.interest_portion))}</td>
                  <td className="py-2 text-right">
                    <ConfirmAction
                      title="Remove payment?"
                      description="The payment and its booked transaction are deleted, and the balance is restored."
                      confirmLabel="Remove"
                      fields={{ intent: "delete-payment", id: p.id }}
                      trigger={(open) => (
                        <Button size="icon-sm" variant="ghost" aria-label="Remove payment" onClick={open}>
                          <Trash2 />
                        </Button>
                      )}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">No payments recorded yet.</p>
        )}
      </Dialog>
    </>
  );
}
