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
import { useT } from "~/hooks/use-i18n";

/** Labels: translation keys `paymentMethods.<value>`. */
export const PAYMENT_METHODS = ["card", "bank_transfer", "cash", "direct_debit", "mobile", "other"] as const;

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
  const t = useT();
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
      title={editing ? t("transactions.form.editTitle") : t("transactions.form.newTitle")}
      description={type === "transfer" ? t("transactions.form.transferHint") : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="transaction-form" loading={fetcher.state !== "idle"} disabled={!accounts.length}>
            {editing ? t("common.saveChanges") : t("transactions.form.add")}
          </Button>
        </>
      }
    >
      {!accounts.length ? (
        <p className="text-sm text-muted-foreground">{t("transactions.form.noAccounts")}</p>
      ) : (
        <fetcher.Form id="transaction-form" method="post" action="/transactions" className="grid gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="intent" value={editing ? "update" : "create"} />
          {editing && <input type="hidden" name="id" value={transaction.id} />}
          <input type="hidden" name="type" value={type} />
          <div className="sm:col-span-2">
            <Segmented<TxType>
              label={t("transactions.form.type")}
              value={type}
              onChange={setType}
              options={[
                { value: "expense", label: t("txTypes.expense") },
                { value: "income", label: t("txTypes.income") },
                { value: "transfer", label: t("txTypes.transfer") },
              ]}
            />
          </div>
          <Field label={t("common.description")} error={errors.description} className="sm:col-span-2">
            {(p) => <Input {...p} name="description" defaultValue={transaction?.description} placeholder={t("transactions.form.descriptionPlaceholder")} autoFocus />}
          </Field>
          <Field label={crossCurrency ? t("transactions.form.amountIn", { currency: from?.currency }) : t("common.amount")} error={errors.amount}>
            {(p) => (
              <Input {...p} name="amount" inputMode="decimal" defaultValue={transaction ? toMoneyString(transaction.amount) : ""} placeholder="0.00" className="tabular" />
            )}
          </Field>
          <Field label={t("common.date")} error={errors.transaction_date}>
            {(p) => <Input {...p} type="date" name="transaction_date" defaultValue={transaction?.transaction_date ?? today()} />}
          </Field>
          <Field label={type === "transfer" ? t("transactions.form.fromAccount") : t("common.account")} error={errors.account_id}>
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
            <Field label={t("transactions.form.toAccount")} error={errors.transfer_account_id}>
              {(p) => (
                <Select {...p} name="transfer_account_id" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                  <option value="">{t("transactions.form.selectAccount")}</option>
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
            <Field label={t("common.category")} error={errors.category_id}>
              {(p) => (
                <Select {...p} name="category_id" defaultValue={transaction?.category_id ?? ""} key={type}>
                  <option value="">{t("common.uncategorized")}</option>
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
              label={t("transactions.form.amountReceived", { currency: to?.currency })}
              error={errors.transfer_amount}
              hint={t("transactions.form.crossCurrencyHint")}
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
          <Field label={t("transactions.merchant")} error={errors.merchant}>
            {(p) => <Input {...p} name="merchant" defaultValue={transaction?.merchant ?? ""} placeholder={t("common.optional")} />}
          </Field>
          <Field label={t("transactions.paymentMethod")} error={errors.payment_method}>
            {(p) => (
              <Select {...p} name="payment_method" defaultValue={transaction?.payment_method ?? ""}>
                <option value="">—</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`paymentMethods.${m}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("common.notes")} error={errors.notes} className="sm:col-span-2">
            {(p) => <Textarea {...p} name="notes" defaultValue={transaction?.notes ?? ""} rows={2} placeholder={t("common.optional")} />}
          </Field>
        </fetcher.Form>
      )}
    </Dialog>
  );
}
