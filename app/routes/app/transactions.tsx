import { useMemo, useRef, useState } from "react";
import { Form, Link, useFetcher, useNavigation, useSubmit, data } from "react-router";
import { ArrowLeftRight, Download, FileUp, Filter, Pencil, Plus, Receipt, Trash2, X } from "lucide-react";
import type { Route } from "./+types/transactions";
import { getSupabase, getUser } from "~/lib/auth.server";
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

export const meta: Route.MetaFunction = () => [{ title: "Transactions — Ledgerly" }];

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
      return ok("Transaction added", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid transaction", 400, intent);
    if ((await linkedIds(supabase, [id.data])).size) return fail("This transaction belongs to a debt payment or savings contribution. Edit it there.", 409, intent);
    const { error } = await supabase.from("transactions").update(values).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Transaction updated", { intent });
  }

  if (intent === "delete" || intent === "bulk-delete") {
    const raw = intent === "delete" ? [str(form.get("id"))] : str(form.get("ids")).split(",");
    const ids = raw.filter((v) => uuid.safeParse(v).success).slice(0, 500);
    if (!ids.length) return fail("Nothing selected", 400, intent);
    const linked = await linkedIds(supabase, ids);
    const deletable = ids.filter((i) => !linked.has(i));
    if (!deletable.length) return fail("Linked transactions must be removed from Debts or Savings.", 409, intent);
    const { error, count } = await supabase.from("transactions").delete({ count: "exact" }).in("id", deletable);
    if (error) return failDb(error, intent);
    const skipped = ids.length - deletable.length;
    return ok(`${count ?? deletable.length} transaction${(count ?? deletable.length) === 1 ? "" : "s"} deleted${skipped ? ` (${skipped} linked skipped)` : ""}`, { intent });
  }

  if (intent === "import") {
    const accountId = uuid.safeParse(form.get("account_id"));
    if (!accountId.success) return fail("Choose an account to import into", 400, intent);
    let raw: unknown;
    try {
      raw = JSON.parse(str(form.get("rows")));
    } catch {
      return fail("Could not read the import data", 400, intent);
    }
    if (!Array.isArray(raw) || !raw.length) return fail("The file contains no rows", 400, intent);
    if (raw.length > CSV_IMPORT_LIMIT) return fail(`Import at most ${CSV_IMPORT_LIMIT} rows at a time`, 400, intent);

    const { data: cats } = await supabase.from("categories").select("id,name,type");
    const catKey = new Map((cats ?? []).map((c) => [`${c.type}:${c.name.toLowerCase()}`, c.id]));
    const rows = [];
    for (let i = 0; i < raw.length; i++) {
      const r = ImportRowSchema.safeParse(raw[i]);
      if (!r.success) return fail(`Row ${i + 1}: ${r.error.issues[0]?.message ?? "invalid"}`, 422, intent);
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
    if (error) return fail(dbMessage(error, "Import failed. No transactions were imported."), 400, intent);
    return ok(`Imported ${n} transaction${n === 1 ? "" : "s"}`, { intent });
  }

  throw data("Unknown action", { status: 400 });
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
      setIssues(["The file needs a header row and at least one data row."]);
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
      setIssues(["Required columns: date, description, amount. Optional: type, category, merchant, payment_method, notes."]);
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
      if (!date) return problems.push(`Line ${line}: invalid date "${r[ci.date] ?? ""}"`);
      if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) === 0) return problems.push(`Line ${line}: invalid amount "${r[ci.amount] ?? ""}"`);
      const description = (r[ci.description] ?? "").trim();
      if (!description) return problems.push(`Line ${line}: missing description`);
      if (explicit === "transfer") return problems.push(`Line ${line}: transfers can't be imported — add them manually`);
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
    if (out.length > CSV_IMPORT_LIMIT) problems.unshift(`Only ${CSV_IMPORT_LIMIT} rows can be imported at once.`);
    setRows(out.slice(0, CSV_IMPORT_LIMIT));
    setIssues(problems);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Import transactions from CSV"
      description="Columns: date, description, amount (negative = expense), optional type, category, merchant, payment_method, notes."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="import-form" disabled={!rows.length || issues.length > 0} loading={fetcher.state !== "idle"}>
            Import {rows.length ? `${rows.length} rows` : ""}
          </Button>
        </>
      }
    >
      <fetcher.Form id="import-form" method="post" className="space-y-4">
        <input type="hidden" name="intent" value="import" />
        <input type="hidden" name="rows" value={JSON.stringify(rows)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Import into account">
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
          <Field label="Date order for 01/02/2026 style dates">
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
                <option value="dmy">Day first (DD/MM/YYYY)</option>
                <option value="mdy">Month first (MM/DD/YYYY)</option>
              </Select>
            )}
          </Field>
        </div>
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center text-sm hover:bg-muted">
          <FileUp className="size-5 text-muted-foreground" aria-hidden />
          <span className="font-medium">{fileName || "Choose a CSV file"}</span>
          <span className="text-xs text-muted-foreground">Comma or semicolon separated, UTF-8</span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 5_000_000) {
                setIssues(["File is larger than 5 MB."]);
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
            <p className="mb-1 font-medium">Fix these problems and choose the file again:</p>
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
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Description</th>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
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
            {rows.length > 6 && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">+ {rows.length - 6} more rows</p>}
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
  if (!tx) return null;
  const category = categories.find((c) => c.id === tx.category_id);
  const pm = PAYMENT_METHODS.find((m) => m.value === tx.payment_method)?.label ?? tx.payment_method;
  const rows: [string, React.ReactNode][] = [
    ["Type", <span className="capitalize">{tx.type}</span>],
    ["Date", date(tx.transaction_date)],
    [tx.type === "transfer" ? "From" : "Account", accountName(tx.account_id)],
    ...(tx.type === "transfer" ? ([["To", accountName(tx.transfer_account_id)]] as [string, React.ReactNode][]) : []),
    ...(tx.type !== "transfer" ? ([["Category", <CategoryBadge category={category} />]] as [string, React.ReactNode][]) : []),
    ["Merchant", tx.merchant || "—"],
    ["Payment method", pm || "—"],
    ["Notes", tx.notes || "—"],
  ];
  return (
    <Dialog
      open
      onClose={onClose}
      title={tx.description}
      description={tx.is_recurring ? "Generated from a recurring payment" : linked ? "Linked to a debt payment or savings contribution" : undefined}
      footer={
        <>
          <ConfirmAction
            title="Delete transaction?"
            description="This permanently removes the transaction and updates your balances."
            fields={{ intent: "delete", id: tx.id }}
            onDone={onClose}
            trigger={(open) => (
              <Button variant="ghost" className="mr-auto text-danger" onClick={open} disabled={linked}>
                <Trash2 /> Delete
              </Button>
            )}
          />
          <Button variant="outline" onClick={onEdit} disabled={linked}>
            <Pencil /> Edit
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
  const [editing, setEditing] = useState<TransactionRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [viewing, setViewing] = useState<TransactionRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const filterForm = useRef<HTMLFormElement>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  const linkedSet = useMemo(() => new Set(linked), [linked]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accountName = (id: string | null) => (id ? (accountsById[id]?.name ?? "Unknown account") : "—");
  const currencyOf = (id: string) => accountsById[id]?.currency;
  const hasFilters = !!(filters.q || filters.type || filters.account || filters.category || filters.from || filters.to);
  const searching = navigation.state === "loading" && navigation.location?.pathname === "/transactions";

  const exportHref = useMemo(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v && k !== "page") p.set(k, String(v));
    return `/transactions/export.csv?${p}`;
  }, [filters]);

  const allOnPage = transactions.length > 0 && transactions.every((t) => selected.has(t.id));
  const toggleAll = () => setSelected(allOnPage ? new Set() : new Set(transactions.map((t) => t.id)));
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
        title="Transactions"
        description="Every income, expense and transfer across your accounts."
        actions={
          <>
            <Button variant="outline" onClick={() => setImporting(true)} disabled={!accounts.length}>
              <FileUp /> Import
            </Button>
            <a href={exportHref} className={buttonClass("outline")} download>
              <Download /> Export CSV
            </a>
            <Button onClick={() => setCreating(true)}>
              <Plus /> New transaction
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
            placeholder="Search description, merchant…"
            defaultValue={filters.q}
            aria-label="Search transactions"
            onChange={(e) => {
              const form = e.currentTarget.form;
              window.clearTimeout(searchTimer.current);
              searchTimer.current = window.setTimeout(() => form && submit(form, { replace: true, preventScrollReset: true }), 300);
            }}
          />
          <Select name="type" defaultValue={filters.type} aria-label="Filter by type">
            <option value="">All types</option>
            <option value="income">Income</option>
            <option value="expense">Expense</option>
            <option value="transfer">Transfer</option>
          </Select>
          <Select name="account" defaultValue={filters.account} aria-label="Filter by account">
            <option value="">All accounts</option>
            {Object.values(accountsById).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.is_active ? "" : " (archived)"}
              </option>
            ))}
          </Select>
          <Select name="category" defaultValue={filters.category} aria-label="Filter by category">
            <option value="">All categories</option>
            <option value="none">Uncategorized</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input type="date" name="from" defaultValue={filters.from} aria-label="From date" />
          <Input type="date" name="to" defaultValue={filters.to} aria-label="To date" />
          <Select name="sort" defaultValue={filters.sort} aria-label="Sort">
            <option value="date_desc">Newest first</option>
            <option value="date_asc">Oldest first</option>
            <option value="amount_desc">Amount: high → low</option>
            <option value="amount_asc">Amount: low → high</option>
          </Select>
        </Form>

        {selected.size > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-border bg-accent/50 px-4 py-2 text-[13px]">
            <span className="font-medium">{selected.size} selected</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                <X /> Clear
              </Button>
              <ConfirmAction
                title={`Delete ${selected.size} transaction${selected.size === 1 ? "" : "s"}?`}
                description="This permanently removes the selected transactions and updates balances. Transactions linked to debts or savings are skipped."
                fields={{ intent: "bulk-delete", ids: [...selected].join(",") }}
                onDone={() => setSelected(new Set())}
                trigger={(open) => (
                  <Button size="sm" variant="danger" onClick={open}>
                    <Trash2 /> Delete selected
                  </Button>
                )}
              />
            </div>
          </div>
        )}

        {transactions.length === 0 ? (
          <EmptyState
            icon={hasFilters ? Filter : Receipt}
            title={hasFilters ? "No matching transactions" : "No transactions yet"}
            description={
              hasFilters
                ? "Try changing or clearing your filters."
                : accounts.length
                  ? "Add your first transaction or import a CSV from your bank."
                  : "Create an account first, then add transactions."
            }
            action={
              hasFilters ? (
                <Link to="/transactions" className={buttonClass("outline")}>
                  Clear filters
                </Link>
              ) : accounts.length ? (
                <Button onClick={() => setCreating(true)}>
                  <Plus /> New transaction
                </Button>
              ) : (
                <Link to="/accounts" className={buttonClass("primary")}>
                  Create account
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
                    <Checkbox checked={allOnPage} onChange={toggleAll} aria-label="Select all on this page" />
                  </th>
                  <th className="py-2.5 font-medium">Description</th>
                  <th className="py-2.5 font-medium">Category</th>
                  <th className="py-2.5 font-medium">Account</th>
                  <th className="py-2.5 font-medium">Date</th>
                  <th className="py-2.5 pr-4 text-right font-medium">Amount</th>
                  <th className="w-20 py-2.5 pr-4" />
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => {
                  const isLinked = linkedSet.has(t.id);
                  return (
                    <tr key={t.id} className={cn("group border-b border-border last:border-0 hover:bg-muted/40", selected.has(t.id) && "bg-accent/40")}>
                      <td className="py-2.5 pl-4">
                        <Checkbox checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Select ${t.description}`} />
                      </td>
                      <td className="py-2.5">
                        <button type="button" onClick={() => setViewing(t)} className="flex items-center gap-3 text-left">
                          <TxTypeIcon type={t.type} />
                          <span className="min-w-0">
                            <span className="block max-w-[260px] truncate font-medium text-foreground">{t.description}</span>
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              {t.merchant && <span className="truncate">{t.merchant}</span>}
                              {t.is_recurring && <Badge>Recurring</Badge>}
                              {isLinked && <Badge tone="primary">Linked</Badge>}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="py-2.5">
                        {t.type === "transfer" ? (
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                            <ArrowLeftRight className="size-3.5" /> Transfer
                          </span>
                        ) : (
                          <CategoryBadge category={t.category_id ? catById.get(t.category_id) : null} />
                        )}
                      </td>
                      <td className="py-2.5 text-[13px] text-muted-foreground">
                        {t.type === "transfer" ? (
                          <span>
                            {accountName(t.account_id)} → {accountName(t.transfer_account_id)}
                          </span>
                        ) : (
                          accountName(t.account_id)
                        )}
                      </td>
                      <td className="tabular py-2.5 text-[13px] text-muted-foreground">{date(t.transaction_date)}</td>
                      <td className="py-2.5 pr-4 text-right">
                        <Amount type={t.type}>
                          {t.type === "expense" ? "−" : t.type === "income" ? "+" : ""}
                          {money(t.amount, currencyOf(t.account_id))}
                        </Amount>
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        <div className="flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${t.description}`} onClick={() => setEditing(t)} disabled={isLinked}>
                            <Pencil />
                          </Button>
                          <ConfirmAction
                            title="Delete transaction?"
                            description={`"${t.description}" will be permanently removed and balances updated.`}
                            fields={{ intent: "delete", id: t.id }}
                            trigger={(open) => (
                              <Button size="icon-sm" variant="ghost" aria-label={`Delete ${t.description}`} onClick={open} disabled={isLinked}>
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
