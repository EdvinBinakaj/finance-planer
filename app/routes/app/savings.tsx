import { useState } from "react";
import { useFetcher, useNavigate, useSearchParams, data } from "react-router";
import { CheckCircle2, History, MoreHorizontal, Pause, Pencil, PiggyBank, Play, Plus, Trash2 } from "lucide-react";
import type { Route } from "./+types/savings";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { ContributionSchema, GoalSchema, parseForm, uuid } from "~/lib/validation";
import type { SavingsGoalRow } from "~/lib/database.types";
import { dec, percent, sum, toMoneyString } from "~/lib/money";
import { daysBetween, today } from "~/lib/dates";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { Progress } from "~/components/ui/progress";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select, Textarea } from "~/components/ui/input";
import { Dropdown, DropdownItem, DropdownSeparator } from "~/components/ui/dropdown";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { ColorPicker } from "~/components/finance";
import { cn } from "~/components/ui/cn";

export const meta: Route.MetaFunction = () => [{ title: "Savings goals — Ledgerly" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const goalId = new URL(request.url).searchParams.get("goal");
  const { data: goals, error } = await supabase.from("savings_goals").select("*").order("status").order("created_at");
  if (error) loaderError(error, "savings goals");
  let contributions = null;
  if (goalId && uuid.safeParse(goalId).success) {
    const c = await supabase.from("savings_contributions").select("*").eq("goal_id", goalId).order("contribution_date", { ascending: false }).order("created_at", { ascending: false });
    if (c.error) loaderError(c.error, "contributions");
    contributions = c.data ?? [];
  }
  return { goals: goals ?? [], goalId: contributions ? goalId : null, contributions };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "create" || intent === "update") {
    const parsed = parseForm(GoalSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    if (intent === "create") {
      const { data: goal, error } = await supabase.from("savings_goals").insert({ ...parsed.data, user_id: user.id, current_amount: 0 }).select("id").single();
      if (error) return failDb(error, intent);
      const starting = str(form.get("starting_amount")).trim();
      if (starting && /^\d{1,12}(\.\d{1,2})?$/.test(starting) && Number(starting) > 0) {
        const { error: cErr } = await supabase.rpc("add_savings_contribution", { p_goal: goal.id, p_amount: starting, p_date: today(), p_notes: "Starting balance" });
        if (cErr) return failDb(cErr, intent);
      }
      return ok("Savings goal created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid goal");
    const { error } = await supabase.from("savings_goals").update(parsed.data).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Goal updated", { intent });
  }

  if (intent === "contribute") {
    const parsed = parseForm(ContributionSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const d = parsed.data;
    const { error } = await supabase.rpc("add_savings_contribution", {
      p_goal: d.goal_id,
      p_amount: d.amount,
      p_date: d.contribution_date,
      p_from_account: d.from_account_id ?? undefined,
      p_notes: d.notes ?? undefined,
    });
    if (error) return failDb(error, intent);
    return ok(dec(d.amount).isNegative() ? "Withdrawal recorded" : "Contribution added", { intent });
  }

  if (intent === "delete-contribution") {
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid contribution");
    const { error } = await supabase.rpc("delete_savings_contribution", { p_contribution: id.data });
    if (error) return failDb(error, intent);
    return ok("Contribution removed", { intent });
  }

  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return fail("Invalid goal");
  if (intent === "status") {
    const status = str(form.get("status"));
    if (!["active", "paused", "completed"].includes(status)) return fail("Invalid status");
    const { error } = await supabase.from("savings_goals").update({ status: status as SavingsGoalRow["status"] }).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok(status === "completed" ? "Goal marked as completed 🎉" : status === "paused" ? "Goal paused" : "Goal resumed", { intent });
  }
  if (intent === "delete") {
    const { error } = await supabase.rpc("delete_savings_goal", { p_goal: id.data });
    if (error) return failDb(error, intent);
    return ok("Goal deleted", { intent });
  }
  throw data("Unknown action", { status: 400 });
}

function GoalDialog({ open, onClose, goal }: { open: boolean; onClose: () => void; goal?: SavingsGoalRow | null }) {
  const { accounts } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const editing = !!goal;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Edit goal" : "New savings goal"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="goal-form" loading={fetcher.state !== "idle"}>
            {editing ? "Save changes" : "Create goal"}
          </Button>
        </>
      }
    >
      <fetcher.Form id="goal-form" method="post" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={goal.id} />}
        {editing && <input type="hidden" name="status" value={goal.status} />}
        <Field label="Goal name" error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={goal?.name} placeholder="e.g. Emergency fund" autoFocus />}
        </Field>
        <Field label="Target amount" error={errors.target_amount}>
          {(p) => <Input {...p} name="target_amount" inputMode="decimal" className="tabular" defaultValue={goal ? toMoneyString(goal.target_amount) : ""} placeholder="0.00" />}
        </Field>
        <Field label="Target date" error={errors.target_date} hint="Optional">
          {(p) => <Input {...p} type="date" name="target_date" defaultValue={goal?.target_date ?? ""} />}
        </Field>
        <Field label="Savings account" error={errors.account_id} hint="Contributions from other accounts become transfers into it.">
          {(p) => (
            <Select {...p} name="account_id" defaultValue={goal?.account_id ?? ""}>
              <option value="">Not linked</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {!editing && (
          <Field label="Already saved" hint="Optional starting amount">
            {(p) => <Input {...p} name="starting_amount" inputMode="decimal" className="tabular" placeholder="0.00" />}
          </Field>
        )}
        <Field label="Description" error={errors.description} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="description" rows={2} defaultValue={goal?.description ?? ""} />}
        </Field>
        <div className="sm:col-span-2">
          <ColorPicker name="color" defaultValue={goal?.color} />
        </div>
      </fetcher.Form>
    </Dialog>
  );
}

function ContributeDialog({ goal, onClose }: { goal: SavingsGoalRow | null; onClose: () => void }) {
  const { accounts } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  if (!goal) return null;
  const linked = accounts.find((a) => a.id === goal.account_id);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${mode === "deposit" ? "Add to" : "Withdraw from"} ${goal.name}`}
      description={linked ? `Linked to ${linked.name}. Choosing a source account creates a transfer — never income or expense.` : "Track money set aside for this goal."}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="contribute-form" loading={fetcher.state !== "idle"}>
            {mode === "deposit" ? "Add contribution" : "Record withdrawal"}
          </Button>
        </>
      }
    >
      <fetcher.Form
        id="contribute-form"
        method="post"
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          if (mode === "withdraw") {
            const input = e.currentTarget.elements.namedItem("amount") as HTMLInputElement;
            if (input.value && !input.value.startsWith("-")) input.value = `-${input.value}`;
          }
        }}
      >
        <input type="hidden" name="intent" value="contribute" />
        <input type="hidden" name="goal_id" value={goal.id} />
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5">
          {(["deposit", "withdraw"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn("rounded-md py-1.5 text-[13px] font-medium", mode === m ? "bg-card shadow-sm" : "text-muted-foreground")}
            >
              {m === "deposit" ? "Deposit" : "Withdraw"}
            </button>
          ))}
        </div>
        <Field label="Amount" error={errors.amount}>
          {(p) => <Input {...p} name="amount" inputMode="decimal" className="tabular" placeholder="0.00" autoFocus />}
        </Field>
        <Field label="Date" error={errors.contribution_date}>
          {(p) => <Input {...p} type="date" name="contribution_date" defaultValue={today()} />}
        </Field>
        {linked && (
          <Field label={mode === "deposit" ? "From account" : "To account"} error={errors.from_account_id} hint="Leave empty if the money is already in the savings account.">
            {(p) => (
              <Select {...p} name="from_account_id" defaultValue="">
                <option value="">No transfer</option>
                {accounts
                  .filter((a) => a.id !== goal.account_id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Note" error={errors.notes}>
          {(p) => <Input {...p} name="notes" placeholder="Optional" />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

function GoalCard({ goal, onEdit, onContribute, onDelete }: { goal: SavingsGoalRow; onEdit: () => void; onContribute: () => void; onDelete: () => void }) {
  const { money, date } = useFormat();
  const navigate = useNavigate();
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const pct = percent(goal.current_amount, goal.target_amount);
  const remaining = dec(goal.target_amount).minus(goal.current_amount);
  const color = goal.color ?? "var(--primary)";
  const days = goal.target_date ? daysBetween(today(), goal.target_date) : null;
  const monthlyNeeded = days && days > 0 && remaining.gt(0) ? remaining.div(Math.max(days / 30.4375, 1)).toDecimalPlaces(2) : null;
  const setStatus = (status: string) => fetcher.submit({ intent: "status", id: goal.id, status }, { method: "post" });
  return (
    <div className={cn("card-surface flex flex-col gap-4 p-5", goal.status !== "active" && "opacity-80")}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl" style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }} aria-hidden>
            <PiggyBank className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{goal.name}</p>
            <p className="text-xs text-muted-foreground">{goal.target_date ? `Target ${date(goal.target_date)}` : "No target date"}</p>
          </div>
        </div>
        <Dropdown
          label={`${goal.name} actions`}
          trigger={(p) => (
            <Button variant="ghost" size="icon-sm" aria-label={`${goal.name} actions`} {...p}>
              <MoreHorizontal />
            </Button>
          )}
        >
          {(close) => (
            <>
              <DropdownItem icon={<Pencil />} onSelect={() => (close(), onEdit())}>
                Edit
              </DropdownItem>
              <DropdownItem icon={<History />} onSelect={() => (close(), navigate(`?goal=${goal.id}`, { preventScrollReset: true }))}>
                Contributions
              </DropdownItem>
              {goal.status === "active" && (
                <DropdownItem icon={<Pause />} onSelect={() => (close(), setStatus("paused"))}>
                  Pause
                </DropdownItem>
              )}
              {goal.status !== "active" && (
                <DropdownItem icon={<Play />} onSelect={() => (close(), setStatus("active"))}>
                  Reactivate
                </DropdownItem>
              )}
              {goal.status !== "completed" && (
                <DropdownItem icon={<CheckCircle2 />} onSelect={() => (close(), setStatus("completed"))}>
                  Mark completed
                </DropdownItem>
              )}
              <DropdownSeparator />
              <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), onDelete())}>
                Delete
              </DropdownItem>
            </>
          )}
        </Dropdown>
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="tabular text-xl font-semibold tracking-tight">{money(goal.current_amount)}</span>
          <span className="tabular text-[13px] text-muted-foreground">of {money(goal.target_amount)}</span>
        </div>
        <Progress value={pct} tone="success" className="mt-2" label={`${goal.name} progress`} />
        <div className="mt-2 flex justify-between text-xs text-muted-foreground">
          <span className="tabular">{remaining.gt(0) ? `${money(remaining)} to go` : "Target reached"}</span>
          <span className="tabular font-medium text-foreground">{Math.round(pct)}%</span>
        </div>
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
        <span className="text-xs text-muted-foreground">
          {goal.status === "completed" ? (
            <Badge tone="success">Completed</Badge>
          ) : goal.status === "paused" ? (
            <Badge>Paused</Badge>
          ) : monthlyNeeded ? (
            <>
              <span className="tabular">{money(monthlyNeeded)}</span>/mo needed
            </>
          ) : days !== null && days <= 0 && remaining.gt(0) ? (
            <Badge tone="danger">Past target date</Badge>
          ) : (
            "On track"
          )}
        </span>
        <Button size="sm" variant="outline" onClick={onContribute} disabled={goal.status === "completed"}>
          <Plus /> Contribute
        </Button>
      </div>
    </div>
  );
}

export default function Savings({ loaderData }: Route.ComponentProps) {
  const { goals, contributions, goalId } = loaderData;
  const { money, date } = useFormat();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SavingsGoalRow | null>(null);
  const [contributing, setContributing] = useState<SavingsGoalRow | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const totalSaved = sum(goals.map((g) => g.current_amount));
  const totalTarget = sum(goals.filter((g) => g.status !== "completed").map((g) => g.target_amount));
  const historyGoal = goals.find((g) => g.id === goalId);

  return (
    <>
      <PageHeader
        title="Savings goals"
        description="Set targets, track contributions and stay on pace."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New goal
          </Button>
        }
      />
      {goals.length > 0 && (
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <StatCard label="Total saved" value={money(totalSaved)} />
          <StatCard label="Open targets" value={money(totalTarget)} footer={<span>{goals.filter((g) => g.status === "active").length} active goals</span>} />
          <StatCard label="Completed" value={String(goals.filter((g) => g.status === "completed").length)} />
        </div>
      )}
      {goals.length === 0 ? (
        <Card>
          <EmptyState
            icon={PiggyBank}
            title="No savings goals yet"
            description="Create a goal for an emergency fund, a trip or a new home, and add contributions as you save."
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> New goal
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {goals.map((g) => (
            <GoalCard key={g.id} goal={g} onEdit={() => setEditing(g)} onContribute={() => setContributing(g)} onDelete={() => setDeleting(g.id)} />
          ))}
        </div>
      )}
      <GoalDialog key={`new-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <GoalDialog key={editing?.id ?? "edit"} open={!!editing} onClose={() => setEditing(null)} goal={editing} />
      <ContributeDialog key={contributing?.id ?? "none"} goal={contributing} onClose={() => setContributing(null)} />
      <ConfirmAction
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete savings goal?"
        description="The goal and its contribution history are removed. Transfers between accounts stay in your transactions."
        fields={{ intent: "delete", id: deleting ?? "" }}
      />
      <Dialog
        open={!!historyGoal && !!contributions}
        onClose={() => {
          const n = new URLSearchParams(params);
          n.delete("goal");
          navigate(`?${n}`, { replace: true, preventScrollReset: true });
        }}
        title={`${historyGoal?.name ?? "Goal"} — contributions`}
        size="lg"
      >
        {contributions && contributions.length > 0 ? (
          <ul className="divide-y divide-border">
            {contributions.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                <div>
                  <p className="font-medium">{c.notes || (dec(c.amount).isNegative() ? "Withdrawal" : "Contribution")}</p>
                  <p className="text-xs text-muted-foreground">
                    {date(c.contribution_date)}
                    {c.transaction_id && " · transfer recorded"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("tabular font-medium", dec(c.amount).isNegative() ? "text-danger" : "text-success")}>
                    {dec(c.amount).isNegative() ? "−" : "+"}
                    {money(dec(c.amount).abs())}
                  </span>
                  <ConfirmAction
                    title="Remove contribution?"
                    description="The contribution and its linked transfer (if any) are deleted."
                    confirmLabel="Remove"
                    fields={{ intent: "delete-contribution", id: c.id }}
                    trigger={(open) => (
                      <Button size="icon-sm" variant="ghost" aria-label="Remove contribution" onClick={open}>
                        <Trash2 />
                      </Button>
                    )}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">No contributions yet.</p>
        )}
      </Dialog>
    </>
  );
}
