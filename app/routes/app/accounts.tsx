import { useState } from "react";
import { Link, useFetcher, data } from "react-router";
import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import type { Route } from "./+types/accounts";
import { getSupabase, getUser } from "~/lib/auth.server";
import { totalsByCurrency } from "~/lib/money";
import { fail, failDb, getAccountsWithBalances, invalid, ok, str } from "~/lib/finance.server";
import { AccountSchema, parseForm, uuid } from "~/lib/validation";
import type { AccountRow } from "~/lib/database.types";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { EmptyState } from "~/components/ui/empty-state";
import { Dropdown, DropdownItem, DropdownSeparator } from "~/components/ui/dropdown";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { ACCOUNT_TYPE_META } from "~/components/finance";
import { AccountDialog } from "~/components/forms/account-form";
import { Segmented } from "~/components/ui/segmented";
import { dec } from "~/lib/money";
import { cn } from "~/components/ui/cn";

export const meta: Route.MetaFunction = () => [{ title: "Accounts — Ledgerly" }];

export async function loader({ context }: Route.LoaderArgs) {
  const accounts = await getAccountsWithBalances(getSupabase(context), { includeArchived: true });
  return { accounts };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "create" || intent === "update") {
    const parsed = parseForm(AccountSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    if (intent === "create") {
      const { error } = await supabase.from("accounts").insert({ ...parsed.data, user_id: user.id });
      if (error) return failDb(error, intent);
      return ok("Account created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid account");
    const { error } = await supabase.from("accounts").update(parsed.data).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Account updated", { intent });
  }

  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return fail("Invalid account");

  if (intent === "archive" || intent === "restore") {
    const { error } = await supabase.from("accounts").update({ is_active: intent === "restore" }).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok(intent === "archive" ? "Account archived" : "Account restored", { intent });
  }

  if (intent === "delete") {
    // Deleting is only safe when nothing references the account.
    const refs = await Promise.all([
      supabase.from("transactions").select("id", { count: "exact", head: true }).or(`account_id.eq.${id.data},transfer_account_id.eq.${id.data}`),
      supabase.from("recurring_payments").select("id", { count: "exact", head: true }).eq("account_id", id.data),
      supabase.from("debt_payments").select("id", { count: "exact", head: true }).eq("account_id", id.data),
      supabase.from("savings_goals").select("id", { count: "exact", head: true }).eq("account_id", id.data),
      supabase.from("planned_transactions").select("id", { count: "exact", head: true }).eq("account_id", id.data),
    ]);
    if (refs.some((r) => (r.count ?? 0) > 0)) {
      return fail("This account has transactions or linked records. Archive it instead to keep your history intact.", 409, intent);
    }
    const { error } = await supabase.from("accounts").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Account deleted", { intent });
  }

  throw data("Unknown action", { status: 400 });
}

function AccountCard({ account, onEdit }: { account: AccountRow & { balance: string }; onEdit: () => void }) {
  const { money } = useFormat();
  const fetcher = useFetcher();
  const [confirming, setConfirming] = useState(false);
  useFetcherToast(fetcher);
  const meta = ACCOUNT_TYPE_META[account.account_type] ?? ACCOUNT_TYPE_META.other;
  const color = account.color ?? "var(--primary)";
  const negative = dec(account.balance).isNegative();
  return (
    <div className={cn("card-surface group relative flex flex-col gap-5 p-5 transition-shadow hover:shadow-md", !account.is_active && "opacity-70")}>
      <div className="flex items-start justify-between gap-3">
        <Link to={`/accounts/${account.id}`} className="flex min-w-0 items-center gap-3 after:absolute after:inset-0 after:content-['']">
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}
            aria-hidden
          >
            <meta.icon className="size-[18px]" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">{account.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{account.institution || meta.label}</span>
          </span>
        </Link>
        <div className="relative z-10">
          <Dropdown
            label={`${account.name} actions`}
            trigger={(p) => (
              <Button variant="ghost" size="icon-sm" aria-label={`${account.name} actions`} {...p}>
                <MoreHorizontal />
              </Button>
            )}
          >
            {(close) => (
              <>
                <DropdownItem icon={<Pencil />} onSelect={() => (close(), onEdit())}>
                  Edit
                </DropdownItem>
                <DropdownItem
                  icon={account.is_active ? <Archive /> : <ArchiveRestore />}
                  onSelect={() => {
                    close();
                    fetcher.submit({ intent: account.is_active ? "archive" : "restore", id: account.id }, { method: "post", action: "/accounts" });
                  }}
                >
                  {account.is_active ? "Archive" : "Restore"}
                </DropdownItem>
                <DropdownSeparator />
                <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), setConfirming(true))}>
                  Delete
                </DropdownItem>
              </>
            )}
          </Dropdown>
          <ConfirmAction
            open={confirming}
            onOpenChange={setConfirming}
            title="Delete account?"
            description="Only accounts without transactions or linked records can be deleted. This cannot be undone."
            fields={{ intent: "delete", id: account.id }}
            action="/accounts"
          />
        </div>
      </div>
      <div>
        <p className="text-xs text-muted-foreground">Current balance</p>
        <p className={cn("tabular mt-0.5 text-2xl font-semibold tracking-tight", negative && "text-danger")}>{money(account.balance, account.currency)}</p>
      </div>
      <div className="flex items-center gap-2">
        <Badge>{meta.label}</Badge>
        <Badge>{account.currency}</Badge>
        {!account.is_active && <Badge tone="warning">Archived</Badge>}
      </div>
    </div>
  );
}

export default function Accounts({ loaderData }: Route.ComponentProps) {
  const { profile } = useAppData();
  const { money } = useFormat();
  const [view, setView] = useState<"active" | "archived">("active");
  const [editing, setEditing] = useState<AccountRow | null>(null);
  const [creating, setCreating] = useState(false);
  const active = loaderData.accounts.filter((a) => a.is_active);
  const archived = loaderData.accounts.filter((a) => !a.is_active);
  const list = view === "active" ? active : archived;
  const totals = totalsByCurrency(active, profile.currency);

  return (
    <>
      <PageHeader
        title="Accounts"
        description={
          <>
            Total in {profile.currency}: <span className="tabular font-medium text-foreground">{money(totals.total)}</span>
            {totals.otherCurrencies.map((o) => (
              <span key={o.currency} className="tabular">
                {" "}
                · {money(o.total, o.currency)}
              </span>
            ))}
          </>
        }
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New account
          </Button>
        }
      />
      {archived.length > 0 && (
        <div className="mb-4">
          <Segmented
            label="Show accounts"
            value={view}
            onChange={setView}
            size="sm"
            options={[
              { value: "active", label: `Active (${active.length})` },
              { value: "archived", label: `Archived (${archived.length})` },
            ]}
          />
        </div>
      )}
      {list.length === 0 ? (
        <div className="card-surface">
          <EmptyState
            icon={Wallet}
            title={view === "active" ? "No accounts yet" : "No archived accounts"}
            description="Add your bank accounts, cash, credit cards and investment accounts to start tracking balances."
            action={
              view === "active" && (
                <Button onClick={() => setCreating(true)}>
                  <Plus /> New account
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => (
            <AccountCard key={a.id} account={a} onEdit={() => setEditing(a)} />
          ))}
        </div>
      )}
      <AccountDialog open={creating} onClose={() => setCreating(false)} />
      <AccountDialog open={!!editing} onClose={() => setEditing(null)} account={editing} />
    </>
  );
}
