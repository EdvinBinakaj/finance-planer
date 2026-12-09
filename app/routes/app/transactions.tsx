import { useMemo, useRef, useState } from "react";
import { Form, Link, useFetcher, useNavigation, useSubmit, data } from "react-router";
import { ArrowLeftRight, Download, FileUp, Filter, Pencil, Plus, Receipt, Trash2, X } from "lucide-react";
import type { Route } from "./+types/transactions";
import { getSupabase, getUser } from "~/lib/auth.server";
import { pageTitle } from "~/lib/meta";
import { useT } from "~/hooks/use-i18n";
import { dbMessage, fail, failDb, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { TX_PAGE_SIZE } from "~/lib/transactions";
import { parseTxFilters, txQuery } from "~/lib/transactions.server";
import { CSV_IMPORT_LIMIT, ImportRowSchema, parseForm, TransactionSchema, uuid } from "~/lib/validation";
import type { TransactionRow } from "~/lib/database.types";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Card } from "~/components/ui/card";
import { Button, buttonClass } from "~/components/ui/button";
import { Checkbox, Field, Input, Select } from "~/components/ui/input";
import { EmptyState } from "~/components/ui/empty-state";
import { Pagination } from "~/components/ui/pagination";
import { Dialog } from "~/components/ui/dialog";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { Amount, CategoryBadge, TxTypeIcon } from "~/components/finance";
import { PAYMENT_METHODS, TransactionDialog } from "~/components/forms/transaction-form";
import { cn } from "~/components/ui/cn";
import { normaliseDate, parseCsv } from "~/lib/csv";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.transactions");

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const filters = parseTxFilters(new URL(request.url));
  const fromIdx = (filters.page - 1) * TX_PAGE_SIZE;
  const [{ data: rows, error, count }, { data: allAccounts, error: aErr }] = await Promise.all([
    txQuery(supabase, filters, { count: true }).range(fromIdx, fromIdx + TX_PAGE_SIZE - 1),
    supabase.from("accounts").select("id,name,currency,is_active"),
  ]);
  if (error) loaderError(error, "transactions");
  if (aErr) loaderError(aErr, "accounts");

  const ids = (rows ?? []).map((r) => r.id);
  let linked: string[] = [];
  if (ids.length) {
    const [dp, sc] = await Promise.all([
      supabase.from("debt_payments").select("transaction_id").in("transaction_id", ids),
      supabase.from("savings_contributions").select("transaction_id").in("transaction_id", ids),
    ]);
    linked = [...(dp.data ?? []), ...(sc.data ?? [])].map((r) => r.transaction_id!).filter(Boolean);
  }
  return { transactions: rows ?? [], total: count ?? 0, filters, accountsById: Object.fromEntries((allAccounts ?? []).map((a) => [a.id, a])), linked };
}

async function linkedIds(supabase: ReturnType<typeof getSupabase>, ids: string[]) {
  const [dp, sc] = await Promise.all([
    supabase.from("debt_payments").select("transaction_id").in("transaction_id", ids),
    supabase.from("savings_contributions").select("transaction_id").in("transaction_id", ids),
  ]);
  return new Set([...(dp.data ?? []), ...(sc.data ?? [])].map((r) => r.transaction_id));
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "create" || intent === "update") {
    const parsed = parseForm(TransactionSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const values = { ...parsed.data, user_id: user.id };
    if (intent === "create") {
      const { error } = await supabase.from("transactions").insert(values);
      if (error) return failDb(error, intent);
      return ok("transactions.msg.added", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound", 400, intent);
    if ((await linkedIds(supabase, [id.data])).size) return fail("transactions.msg.linkedEdit", 409, intent);
    const { error } = await supabase.from("transactions").update(values).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("transactions.msg.updated", { intent });
  }

  if (intent === "delete" || intent === "bulk-delete") {
    const raw = intent === "delete" ? [str(form.get("id"))] : str(form.get("ids")).split(",");
    const ids = raw.filter((v) => uuid.safeParse(v).success).slice(0, 500);
    if (!ids.length) return fail("transactions.msg.nothingSelected", 400, intent);
    const linked = await linkedIds(supabase, ids);
    const deletable = ids.filter((i) => !linked.has(i));
    if (!deletable.length) return fail("transactions.msg.linkedDelete", 409, intent);
    const { error, count } = await supabase.from("transactions").delete({ count: "exact" }).in("id", deletable);
    if (error) return failDb(error, intent);
    const skipped = ids.length - deletable.length;
    return ok(skipped ? "transactions.msg.deletedSkipped" : "transactions.msg.deleted", { intent, params: { count: count ?? deletable.length, skipped } });
  }

  if (intent === "import") {
    const accountId = uuid.safeParse(form.get("account_id"));
    if (!accountId.success) return fail("transactions.msg.chooseAccount", 400, intent);
    let raw: unknown;
    try {
      raw = JSON.parse(str(form.get("rows")));
    } catch {
      return fail("transactions.msg.unreadable", 400, intent);
    }
    if (!Array.isArray(raw) || !raw.length) return fail("errors.importEmpty", 400, intent);
    if (raw.length > CSV_IMPORT_LIMIT) return fail("transactions.msg.tooMany", 400, intent, { max: CSV_IMPORT_LIMIT });

    const { data: cats } = await supabase.from("categories").select("id,name,type");
    const catKey = new Map((cats ?? []).map((c) => [`${c.type}:${c.name.toLowerCase()}`, c.id]));
    const rows = [];
    for (let i = 0; i < raw.length; i++) {
      const r = ImportRowSchema.safeParse(raw[i]);
      if (!r.success) return fail("transactions.msg.badRow", 422, intent, { row: i + 1 });
      const d = r.data;
      rows.push({
        account_id: accountId.data,
        category_id: d.category ? (catKey.get(`${d.type}:${d.category.toLowerCase()}`) ?? null) : null,
        type: d.type,
        amount: d.amount,
        description: d.description,
        transaction_date: d.date,
        merchant: d.merchant,
        payment_method: d.payment_method,
        notes: d.notes,
      });
    }
    const { data: n, error } = await supabase.rpc("import_transactions", { p_rows: rows });
    if (error) return fail(dbMessage(error, "transactions.msg.importFailed"), 400, intent);
    return ok("transactions.msg.imported", { intent, params: { count: n } });
  }

  throw data("errors.unknownAction", { status: 400 });
}

/* ------------------------------------------------------------------ */

type ParsedImportRow = { date: string; description: string; amount: string; type: "income" | "expense"; category?: string; merchant?: string; notes?: string; payment_method?: string };

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { accounts } = useAppData();
  const fetcher = useFetcher();
  const [rows, setRows] = useState<ParsedImportRow[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [dayFirst, setDayFirst] = useState(true);
  const t = useT();
  const fileText = useRef("");
  useFetcherToast(fetcher, () => {
    setRows([]);
    setFileName("");
    onClose();
  });

  function parse(text: string, df: boolean) {
    const grid = parseCsv(text);
    if (grid.length < 2) {
      setRows([]);
      setIssues([t("transactions.import.needRows")]);
      return;
    }
    const header = grid[0].map((h) => h.trim().toLowerCase());
    const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
    const ci = {
      date: col("date", "transaction_date", "datum"),
      description: col("description", "desc", "name", "beschreibung"),
      amount: col("amount", "betrag", "value"),
      type: col("type"),
      category: col("category", "kategorie"),
      merchant: col("merchant", "payee"),
      notes: col("notes", "note", "memo"),
      payment: col("payment_method", "payment method"),
    };
    const problems: string[] = [];
    if (ci.date < 0 || ci.description < 0 || ci.amount < 0) {
      setRows([]);
      setIssues([t("transactions.import.requiredColumns")]);
      return;
    }
    const out: ParsedImportRow[] = [];
    grid.slice(1).forEach((r, i) => {
      const line = i + 2;
      const date = normaliseDate(r[ci.date] ?? "", df);
      let amount = (r[ci.amount] ?? "").trim().replace(/\s/g, "");
      // 1.234,56 → 1234.56 ; 1,234.56 → 1234.56
      if (/,\d{1,2}$/.test(amount)) amount = amount.replace(/\./g, "").replace(",", ".");
      else amount = amount.replace(/,/g, "");
      const negative = amount.startsWith("-");
      amount = amount.replace(/^[-+]/, "");
      const explicit = ci.type >= 0 ? (r[ci.type] ?? "").trim().toLowerCase() : "";
      const type = explicit === "income" || explicit === "expense" ? explicit : negative ? "expense" : "income";
      if (!date) return problems.push(t("transactions.import.badDate", { line, value: r[ci.date] ?? "" }));
      if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) === 0) return problems.push(t("transactions.import.badAmount", { line, value: r[ci.amount] ?? "" }));
      const description = (r[ci.description] ?? "").trim();
      if (!description) return problems.push(t("transactions.import.noDescription", { line }));
      if (explicit === "transfer") return problems.push(t("transactions.import.noTransfers", { line }));
      out.push({
        date,
        description: description.slice(0, 200),
        amount,
        type,
        category: ci.category >= 0 ? r[ci.category]?.trim() : undefined,
        merchant: ci.merchant >= 0 ? r[ci.merchant]?.trim() || undefined : undefined,
        notes: ci.notes >= 0 ? r[ci.notes]?.trim() || undefined : undefined,
        payment_method: ci.payment >= 0 ? r[ci.payment]?.trim() || undefined : undefined,
      });
    });
    if (out.length > CSV_IMPORT_LIMIT) problems.unshift(t("transactions.import.limit", { max: CSV_IMPORT_LIMIT }));
    setRows(out.slice(0, CSV_IMPORT_LIMIT));
    setIssues(problems);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("transactions.import.title")}
      description={t("transactions.import.description")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="import-form" disabled={!rows.length || issues.length > 0} loading={fetcher.state !== "idle"}>
            {rows.length ? t("transactions.import.submitCount", { count: rows.length }) : t("transactions.import.submit")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="import-form" method="post" className="space-y-4">
        <input type="hidden" name="intent" value="import" />
        <input type="hidden" name="rows" value={JSON.stringify(rows)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("transactions.import.account")}>
            {(p) => (
              <Select {...p} name="account_id">
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("transactions.import.dateOrder")}>
            {(p) => (
              <Select
                {...p}
                value={dayFirst ? "dmy" : "mdy"}
                onChange={(e) => {
                  const df = e.target.value === "dmy";
                  setDayFirst(df);
                  if (fileText.current) parse(fileText.current, df);
                }}
              >
                <option value="dmy">{t("transactions.import.dayFirst")}</option>
                <option value="mdy">{t("transactions.import.monthFirst")}</option>
              </Select>
            )}
          </Field>
        </div>
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center text-sm hover:bg-muted">
          <FileUp className="size-5 text-muted-foreground" aria-hidden />
          <span className="font-medium">{fileName || t("transactions.import.chooseFile")}</span>
          <span className="text-xs text-muted-foreground">{t("transactions.import.fileHint")}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 5_000_000) {
                setIssues([t("transactions.import.tooLarge")]);
                return;
              }
              setFileName(file.name);
              fileText.current = await file.text();
              parse(fileText.current, dayFirst);
            }}
          />
        </label>
        {issues.length > 0 && (
          <div className="max-h-32 overflow-y-auto rounded-lg border border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[color-mix(in_srgb,var(--danger)_6%,transparent)] p-3 text-xs text-danger" role="alert">
            <p className="mb-1 font-medium">{t("transactions.import.fixProblems")}</p>
            <ul className="list-disc pl-4">
              {issues.slice(0, 20).map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        )}
        {rows.length > 0 && !issues.length && (
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-xs">
              <thead className="bg-muted/60 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("common.date")}</th>
                  <th className="px-3 py-2 font-medium">{t("common.description")}</th>
                  <th className="px-3 py-2 font-medium">{t("common.category")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("common.amount")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 6).map((r, i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="px-3 py-1.5 tabular">{r.date}</td>
                    <td className="max-w-[220px] truncate px-3 py-1.5">{r.description}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{r.category || "—"}</td>
                    <td className={cn("px-3 py-1.5 text-right tabular", r.type === "income" ? "text-success" : "")}>
                      {r.type === "expense" ? "-" : "+"}
                      {r.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 6 && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">{t("transactions.import.moreRows", { count: rows.length - 6 })}</p>}
          </div>
        )}
      </fetcher.Form>
    </Dialog>
  );
}

function DetailDialog({
  tx,
  onClose,
  onEdit,
  accountName,
  currency,
  linked,
}: {
  tx: TransactionRow | null;
  onClose: () => void;
  onEdit: () => void;
  accountName: (id: string | null) => string;
  currency?: string;
  linked: boolean;
}) {
  const { categories } = useAppData();
  const { money, date } = useFormat();
  const t = useT();
  if (!tx) return null;
  const category = categories.find((c) => c.id === tx.category_id);
  const pm = (PAYMENT_METHODS as readonly string[]).includes(tx.payment_method ?? "")
    ? t(`paymentMethods.${tx.payment_method as (typeof PAYMENT_METHODS)[number]}`)
    : tx.payment_method;
  const rows: [string, React.ReactNode][] = [
    [t("common.type"), t(`txTypes.${tx.type}`)],
    [t("common.date"), date(tx.transaction_date)],
    [tx.type === "transfer" ? t("common.from") : t("common.account"), accountName(tx.account_id)],
    ...(tx.type === "transfer" ? ([[t("common.to"), accountName(tx.transfer_account_id)]] as [string, React.ReactNode][]) : []),
    ...(tx.type !== "transfer" ? ([[t("common.category"), <CategoryBadge category={category} />]] as [string, React.ReactNode][]) : []),
    [t("transactions.merchant"), tx.merchant || "—"],
    [t("transactions.paymentMethod"), pm || "—"],
    [t("common.notes"), tx.notes || "—"],
  ];
  return (
    <Dialog
      open
      onClose={onClose}
      title={tx.description}
      description={tx.is_recurring ? t("transactions.fromRecurring") : linked ? t("transactions.linkedHint") : undefined}
      footer={
        <>
          <ConfirmAction
            title={t("transactions.deleteTitle")}
            description={t("transactions.deleteText")}
            fields={{ intent: "delete", id: tx.id }}
            onDone={onClose}
            trigger={(open) => (
              <Button variant="ghost" className="mr-auto text-danger" onClick={open} disabled={linked}>
                <Trash2 /> {t("common.delete")}
              </Button>
            )}
          />
          <Button variant="outline" onClick={onEdit} disabled={linked}>
            <Pencil /> {t("common.edit")}
          </Button>
        </>
      }
    >
      <p className={cn("tabular mb-4 text-3xl font-semibold tracking-tight", tx.type === "income" && "text-success")}>
        {tx.type === "expense" ? "−" : tx.type === "income" ? "+" : ""}
        {money(tx.amount, currency)}
      </p>
      <dl className="divide-y divide-border rounded-lg border border-border">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-4 px-3.5 py-2.5 text-[13px]">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

export default function Transactions({ loaderData }: Route.ComponentProps) {
  const { transactions, total, filters, accountsById, linked } = loaderData;
  const { accounts, categories } = useAppData();
  const { money, date } = useFormat();
  const submit = useSubmit();
  const navigation = useNavigation();
  const t = useT();
  const [editing, setEditing] = useState<TransactionRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [viewing, setViewing] = useState<TransactionRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const filterForm = useRef<HTMLFormElement>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  const linkedSet = useMemo(() => new Set(linked), [linked]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accountName = (id: string | null) => (id ? (accountsById[id]?.name ?? t("common.unknownAccount")) : "—");
  const currencyOf = (id: string) => accountsById[id]?.currency;
  const hasFilters = !!(filters.q || filters.type || filters.account || filters.category || filters.from || filters.to);
  const searching = navigation.state === "loading" && navigation.location?.pathname === "/transactions";

  const exportHref = useMemo(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v && k !== "page") p.set(k, String(v));
    return `/transactions/export.csv?${p}`;
  }, [filters]);

  const allOnPage = transactions.length > 0 && transactions.every((tx) => selected.has(tx.id));
  const toggleAll = () => setSelected(allOnPage ? new Set() : new Set(transactions.map((tx) => tx.id)));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <>
      <PageHeader
        title={t("nav.transactions")}
        description={t("transactions.description")}
        actions={
          <>
            <Button variant="outline" onClick={() => setImporting(true)} disabled={!accounts.length}>
              <FileUp /> {t("transactions.import.button")}
            </Button>
            <a href={exportHref} className={buttonClass("outline")} download>
              <Download /> {t("transactions.exportCsv")}
            </a>
            <Button onClick={() => setCreating(true)}>
              <Plus /> {t("transactions.new")}
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <Form
          ref={filterForm}
          method="get"
          className="grid gap-2 border-b border-border p-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[minmax(180px,1.4fr)_repeat(3,minmax(120px,1fr))_repeat(2,minmax(130px,0.9fr))_minmax(130px,1fr)]"
          onChange={(e) => {
            const target = e.target as unknown as HTMLInputElement;
            if (target.name === "q") return; // debounced below
            submit(e.currentTarget, { replace: true, preventScrollReset: true });
          }}
        >
          <Input
            name="q"
            type="search"
            placeholder={t("transactions.searchPlaceholder")}
            defaultValue={filters.q}
            aria-label={t("transactions.search")}
            onChange={(e) => {
              const form = e.currentTarget.form;
              window.clearTimeout(searchTimer.current);
              searchTimer.current = window.setTimeout(() => form && submit(form, { replace: true, preventScrollReset: true }), 300);
            }}
          />
          <Select name="type" defaultValue={filters.type} aria-label={t("transactions.filterType")}>
            <option value="">{t("transactions.allTypes")}</option>
            <option value="income">{t("txTypes.income")}</option>
            <option value="expense">{t("txTypes.expense")}</option>
            <option value="transfer">{t("txTypes.transfer")}</option>
          </Select>
          <Select name="account" defaultValue={filters.account} aria-label={t("transactions.filterAccount")}>
            <option value="">{t("common.allAccounts")}</option>
            {Object.values(accountsById).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.is_active ? "" : " (archived)"}
              </option>
            ))}
          </Select>
          <Select name="category" defaultValue={filters.category} aria-label={t("transactions.filterCategory")}>
            <option value="">{t("transactions.allCategories")}</option>
            <option value="none">{t("common.uncategorized")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input type="date" name="from" defaultValue={filters.from} aria-label={t("common.from")} />
          <Input type="date" name="to" defaultValue={filters.to} aria-label={t("common.to")} />
          <Select name="sort" defaultValue={filters.sort} aria-label={t("transactions.sort")}>
            <option value="date_desc">{t("transactions.sortNewest")}</option>
            <option value="date_asc">{t("transactions.sortOldest")}</option>
            <option value="amount_desc">{t("transactions.sortHigh")}</option>
            <option value="amount_asc">{t("transactions.sortLow")}</option>
          </Select>
        </Form>

        {selected.size > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-border bg-accent/50 px-4 py-2 text-[13px]">
            <span className="font-medium">{t("common.selected", { count: selected.size })}</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                <X /> {t("common.clear")}
              </Button>
              <ConfirmAction
                title={t("transactions.bulkDeleteTitle", { count: selected.size })}
                description={t("transactions.bulkDeleteText")}
                fields={{ intent: "bulk-delete", ids: [...selected].join(",") }}
                onDone={() => setSelected(new Set())}
                trigger={(open) => (
                  <Button size="sm" variant="danger" onClick={open}>
                    <Trash2 /> {t("transactions.deleteSelected")}
                  </Button>
                )}
              />
            </div>
          </div>
        )}

        {transactions.length === 0 ? (
          <EmptyState
            icon={hasFilters ? Filter : Receipt}
            title={hasFilters ? t("transactions.noMatches") : t("transactions.empty")}
            description={
              hasFilters
                ? t("common.tryClearingFilters")
                : accounts.length
                  ? t("transactions.emptyText")
                  : t("transactions.noAccountsText")
            }
            action={
              hasFilters ? (
                <Link to="/transactions" className={buttonClass("outline")}>
                  {t("common.clearFilters")}
                </Link>
              ) : accounts.length ? (
                <Button onClick={() => setCreating(true)}>
                  <Plus /> {t("transactions.new")}
                </Button>
              ) : (
                <Link to="/accounts" className={buttonClass("primary")}>
                  {t("accounts.form.create")}
                </Link>
              )
            }
          />
        ) : (
          <div className={cn("overflow-x-auto transition-opacity", searching && "opacity-60")}>
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="w-10 py-2.5 pl-4">
                    <Checkbox checked={allOnPage} onChange={toggleAll} aria-label={t("common.selectAllOnPage")} />
                  </th>
                  <th className="py-2.5 font-medium">{t("common.description")}</th>
                  <th className="py-2.5 font-medium">{t("common.category")}</th>
                  <th className="py-2.5 font-medium">{t("common.account")}</th>
                  <th className="py-2.5 font-medium">{t("common.date")}</th>
                  <th className="py-2.5 pr-4 text-right font-medium">{t("common.amount")}</th>
                  <th className="w-20 py-2.5 pr-4" />
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => {
                  const isLinked = linkedSet.has(tx.id);
                  return (
                    <tr key={tx.id} className={cn("group border-b border-border last:border-0 hover:bg-muted/40", selected.has(tx.id) && "bg-accent/40")}>
                      <td className="py-2.5 pl-4">
                        <Checkbox checked={selected.has(tx.id)} onChange={() => toggle(tx.id)} aria-label={t("common.selectItem", { name: tx.description })} />
                      </td>
                      <td className="py-2.5">
                        <button type="button" onClick={() => setViewing(tx)} className="flex items-center gap-3 text-left">
                          <TxTypeIcon type={tx.type} />
                          <span className="min-w-0">
                            <span className="block max-w-[260px] truncate font-medium text-foreground">{tx.description}</span>
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              {tx.merchant && <span className="truncate">{tx.merchant}</span>}
                              {tx.is_recurring && <Badge>{t("transactions.recurring")}</Badge>}
                              {isLinked && <Badge tone="primary">{t("transactions.linked")}</Badge>}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="py-2.5">
                        {tx.type === "transfer" ? (
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                            <ArrowLeftRight className="size-3.5" /> {t("txTypes.transfer")}
                          </span>
                        ) : (
                          <CategoryBadge category={tx.category_id ? catById.get(tx.category_id) : null} />
                        )}
                      </td>
                      <td className="py-2.5 text-[13px] text-muted-foreground">
                        {tx.type === "transfer" ? (
                          <span>
                            {accountName(tx.account_id)} → {accountName(tx.transfer_account_id)}
                          </span>
                        ) : (
                          accountName(tx.account_id)
                        )}
                      </td>
                      <td className="tabular py-2.5 text-[13px] text-muted-foreground">{date(tx.transaction_date)}</td>
                      <td className="py-2.5 pr-4 text-right">
                        <Amount type={tx.type}>
                          {tx.type === "expense" ? "−" : tx.type === "income" ? "+" : ""}
                          {money(tx.amount, currencyOf(tx.account_id))}
                        </Amount>
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        <div className="flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <Button size="icon-sm" variant="ghost" aria-label={t("common.editItem", { name: tx.description })} onClick={() => setEditing(tx)} disabled={isLinked}>
                            <Pencil />
                          </Button>
                          <ConfirmAction
                            title={t("transactions.deleteTitle")}
                            description={t("transactions.deleteNamed", { name: tx.description })}
                            fields={{ intent: "delete", id: tx.id }}
                            trigger={(open) => (
                              <Button size="icon-sm" variant="ghost" aria-label={t("common.deleteItem", { name: tx.description })} onClick={open} disabled={isLinked}>
                                <Trash2 />
                              </Button>
                            )}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {total > 0 && (
          <div className="border-t border-border px-3">
            <Pagination page={filters.page} pageSize={TX_PAGE_SIZE} total={total} />
          </div>
        )}
      </Card>

      <TransactionDialog open={creating} onClose={() => setCreating(false)} defaultAccountId={filters.account || undefined} />
      <TransactionDialog open={!!editing} onClose={() => setEditing(null)} transaction={editing} />
      <ImportDialog open={importing} onClose={() => setImporting(false)} />
      <DetailDialog
        tx={viewing}
        linked={!!viewing && linkedSet.has(viewing.id)}
        onClose={() => setViewing(null)}
        onEdit={() => {
          setEditing(viewing);
          setViewing(null);
        }}
        accountName={accountName}
        currency={viewing ? currencyOf(viewing.account_id) : undefined}
      />
    </>
  );
}
