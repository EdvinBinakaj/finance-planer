import { useFetcher } from "react-router";
import type { AccountRow } from "~/lib/database.types";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { CURRENCIES, toMoneyString } from "~/lib/money";
import { ACCOUNT_TYPES } from "~/lib/validation";
import { ColorPicker } from "../finance";
import { Dialog } from "../ui/dialog";
import { Button } from "../ui/button";
import { Field, Input, Select, Textarea } from "../ui/input";
import { useT } from "~/hooks/use-i18n";

export function AccountDialog({ open, onClose, account }: { open: boolean; onClose: () => void; account?: AccountRow | null }) {
  const { profile } = useAppData();
  const fetcher = useFetcher();
  const t = useT();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const editing = !!account;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? t("accounts.form.editTitle") : t("accounts.form.newTitle")}
      description={t("accounts.form.description")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="account-form" loading={fetcher.state !== "idle"}>
            {editing ? t("common.saveChanges") : t("accounts.form.create")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="account-form" method="post" action="/accounts" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={account.id} />}
        <Field label={t("accounts.form.name")} error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={account?.name} placeholder={t("accounts.form.namePlaceholder")} autoFocus />}
        </Field>
        <Field label={t("common.type")} error={errors.account_type}>
          {(p) => (
            <Select {...p} name="account_type" defaultValue={account?.account_type ?? "checking"}>
              {ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`accountTypes.${type}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("accounts.form.institution")} error={errors.institution}>
          {(p) => <Input {...p} name="institution" defaultValue={account?.institution ?? ""} placeholder={t("common.optional")} />}
        </Field>
        <Field label={t("common.currency")} error={errors.currency} hint={editing ? t("accounts.form.currencyHint") : undefined}>
          {(p) => (
            <Select {...p} name="currency" defaultValue={account?.currency ?? profile.currency}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("accounts.form.openingBalance")} error={errors.initial_balance} hint={t("accounts.form.openingBalanceHint")}>
          {(p) => <Input {...p} name="initial_balance" inputMode="decimal" className="tabular" defaultValue={account ? toMoneyString(account.initial_balance) : "0.00"} />}
        </Field>
        <div className="sm:col-span-2">
          <ColorPicker name="color" defaultValue={account?.color} />
        </div>
        <Field label={t("common.notes")} error={errors.notes} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="notes" defaultValue={account?.notes ?? ""} rows={2} placeholder={t("common.optional")} />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}
