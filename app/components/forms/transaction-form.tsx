import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import type { TransactionRow } from "~/lib/database.types";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Dialog } from "../ui/dialog";
import { Button } from "../ui/button";
import { Field, Input, Select, Textarea } from "../ui/input";
import { Segmented } from "../ui/segmented";
import { today } from "~/lib/dates";
import { toMoneyString } from "~/lib/money";

export const PAYMENT_METHODS = [
  { value: "card", label: "Card" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "direct_debit", label: "Direct debit" },
  { value: "mobile", label: "Mobile payment" },
  { value: "other", label: "Other" },
];

type TxType = "income" | "expense" | "transfer";

/** Create / edit a transaction in a modal. Posts to the /transactions action. */
export function TransactionDialog({
  open,
  onClose,
  transaction,
  defaultAccountId,
}: {
  open: boolean;
  onClose: () => void;
  transaction?: TransactionRow | null;
  defaultAccountId?: string;
}) {
  const { accounts, categories } = useAppData();
  const fetcher = useFetcher();
  const editing = !!transaction;
  const [type, setType] = useState<TxType>(transaction?.type ?? "expense");
  const [accountId, setAccountId] = useState(transaction?.account_id ?? defaultAccountId ?? accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(transaction?.transfer_account_id ?? "");

  useEffect(() => {
    if (!open) return;
    setType(transaction?.type ?? "expense");
    setAccountId(transaction?.account_id ?? defaultAccountId ?? accounts[0]?.id ?? "");
    setToAccountId(transaction?.transfer_account_id ?? "");
  }, [open, transaction, defaultAccountId, accounts]);

  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const from = accounts.find((a) => a.id === accountId);
  const to = accounts.find((a) => a.id === toAccountId);
  const crossCurrency = type === "transfer" && from && to && from.currency !== to.currency;
  const cats = categories.filter((c) => c.type === (type === "income" ? "income" : "expense"));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Edit transaction" : "New transaction"}
      description={type === "transfer" ? "Transfers move money between your accounts and are not counted as income or expenses." : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="transaction-form" loading={fetcher.state !== "idle"} disabled={!accounts.length}>
            {editing ? "Save changes" : "Add transaction"}
          </Button>
        </>
      }
    >
      {!accounts.length ? (
        <p className="text-sm text-muted-foreground">Create an account first — every transaction belongs to an account.</p>
      ) : (
        <fetcher.Form id="transaction-form" method="post" action="/transactions" className="grid gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="intent" value={editing ? "update" : "create"} />
          {editing && <input type="hidden" name="id" value={transaction.id} />}
          <input type="hidden" name="type" value={type} />
          <div className="sm:col-span-2">
            <Segmented<TxType>
              label="Transaction type"
              value={type}
              onChange={setType}
              options={[
                { value: "expense", label: "Expense" },
                { value: "income", label: "Income" },
                { value: "transfer", label: "Transfer" },
              ]}
            />
          </div>
          <Field label="Description" error={errors.description} className="sm:col-span-2">
            {(p) => <Input {...p} name="description" defaultValue={transaction?.description} placeholder="e.g. Weekly groceries" autoFocus />}
          </Field>
          <Field label={crossCurrency ? `Amount (${from?.currency})` : "Amount"} error={errors.amount}>
            {(p) => (
              <Input {...p} name="amount" inputMode="decimal" defaultValue={transaction ? toMoneyString(transaction.amount) : ""} placeholder="0.00" className="tabular" />
            )}
          </Field>
          <Field label="Date" error={errors.transaction_date}>
            {(p) => <Input {...p} type="date" name="transaction_date" defaultValue={transaction?.transaction_date ?? today()} />}
          </Field>
          <Field label={type === "transfer" ? "From account" : "Account"} error={errors.account_id}>
            {(p) => (
              <Select {...p} name="account_id" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {type === "transfer" ? (
            <Field label="To account" error={errors.transfer_account_id}>
              {(p) => (
                <Select {...p} name="transfer_account_id" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                  <option value="">Select account…</option>
                  {accounts
                    .filter((a) => a.id !== accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency})
                      </option>
                    ))}
                </Select>
              )}
            </Field>
          ) : (
            <Field label="Category" error={errors.category_id}>
              {(p) => (
                <Select {...p} name="category_id" defaultValue={transaction?.category_id ?? ""} key={type}>
                  <option value="">Uncategorized</option>
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          {crossCurrency && (
            <Field
              label={`Amount received (${to?.currency})`}
              error={errors.transfer_amount}
              hint="Accounts use different currencies — enter the converted amount."
              className="sm:col-span-2"
            >
              {(p) => (
                <Input
                  {...p}
                  name="transfer_amount"
                  inputMode="decimal"
                  className="tabular"
                  defaultValue={transaction?.transfer_amount != null ? toMoneyString(transaction.transfer_amount) : ""}
                />
              )}
            </Field>
          )}
          <Field label="Merchant" error={errors.merchant}>
            {(p) => <Input {...p} name="merchant" defaultValue={transaction?.merchant ?? ""} placeholder="Optional" />}
          </Field>
          <Field label="Payment method" error={errors.payment_method}>
            {(p) => (
              <Select {...p} name="payment_method" defaultValue={transaction?.payment_method ?? ""}>
                <option value="">—</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Notes" error={errors.notes} className="sm:col-span-2">
            {(p) => <Textarea {...p} name="notes" defaultValue={transaction?.notes ?? ""} rows={2} placeholder="Optional" />}
          </Field>
        </fetcher.Form>
      )}
    </Dialog>
  );
}
