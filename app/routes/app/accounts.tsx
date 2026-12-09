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
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.accounts");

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
      return ok("accounts.msg.created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("accounts").update(parsed.data).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("accounts.msg.updated", { intent });
  }

  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return fail("errors.notFound");

  if (intent === "archive" || intent === "restore") {
    const { error } = await supabase.from("accounts").update({ is_active: intent === "restore" }).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok(intent === "archive" ? "accounts.msg.archived" : "accounts.msg.restored", { intent });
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
      return fail("accounts.msg.inUse", 409, intent);
    }
    const { error } = await supabase.from("accounts").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("accounts.msg.deleted", { intent });
  }

  throw data("errors.unknownAction", { status: 400 });
}

function AccountCard({ account, onEdit }: { account: AccountRow & { balance: string }; onEdit: () => void }) {
  const { money } = useFormat();
  const fetcher = useFetcher();
  const [confirming, setConfirming] = useState(false);
  const t = useT();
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
            <span className="block truncate text-xs text-muted-foreground">{account.institution || t(`accountTypes.${account.account_type}`)}</span>
          </span>
        </Link>
        <div className="relative z-10">
          <Dropdown
            label={t("common.actionsFor", { name: account.name })}
            trigger={(p) => (
              <Button variant="ghost" size="icon-sm" aria-label={t("common.actionsFor", { name: account.name })} {...p}>
                <MoreHorizontal />
              </Button>
            )}
          >
            {(close) => (
              <>
                <DropdownItem icon={<Pencil />} onSelect={() => (close(), onEdit())}>
                  {t("common.edit")}
                </DropdownItem>
                <DropdownItem
                  icon={account.is_active ? <Archive /> : <ArchiveRestore />}
                  onSelect={() => {
                    close();
                    fetcher.submit({ intent: account.is_active ? "archive" : "restore", id: account.id }, { method: "post", action: "/accounts" });
                  }}
                >
                  {account.is_active ? t("common.archive") : t("common.restore")}
                </DropdownItem>
                <DropdownSeparator />
                <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), setConfirming(true))}>
                  {t("common.delete")}
                </DropdownItem>
              </>
            )}
          </Dropdown>
          <ConfirmAction
            open={confirming}
            onOpenChange={setConfirming}
            title={t("accounts.deleteTitle")}
            description={t("accounts.deleteText")}
            fields={{ intent: "delete", id: account.id }}
            action="/accounts"
          />
        </div>
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{t("accounts.currentBalance")}</p>
        <p className={cn("tabular mt-0.5 text-2xl font-semibold tracking-tight", negative && "text-danger")}>{money(account.balance, account.currency)}</p>
      </div>
      <div className="flex items-center gap-2">
        <Badge>{t(`accountTypes.${account.account_type}`)}</Badge>
        <Badge>{account.currency}</Badge>
        {!account.is_active && <Badge tone="warning">{t("statuses.archived")}</Badge>}
      </div>
    </div>
  );
}

export default function Accounts({ loaderData }: Route.ComponentProps) {
  const { profile } = useAppData();
  const { money } = useFormat();
  const t = useT();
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
        title={t("nav.accounts")}
        description={
          <>
            {t("accounts.totalIn", { currency: profile.currency })} <span className="tabular font-medium text-foreground">{money(totals.total)}</span>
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
            <Plus /> {t("accounts.new")}
          </Button>
        }
      />
      {archived.length > 0 && (
        <div className="mb-4">
          <Segmented
            label={t("accounts.show")}
            value={view}
            onChange={setView}
            size="sm"
            options={[
              { value: "active", label: `${t("statuses.active")} (${active.length})` },
              { value: "archived", label: `${t("statuses.archived")} (${archived.length})` },
            ]}
          />
        </div>
      )}
      {list.length === 0 ? (
        <div className="card-surface">
          <EmptyState
            icon={Wallet}
            title={view === "active" ? t("accounts.empty") : t("accounts.noArchived")}
            description={t("accounts.emptyText")}
            action={
              view === "active" && (
                <Button onClick={() => setCreating(true)}>
                  <Plus /> {t("accounts.new")}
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
