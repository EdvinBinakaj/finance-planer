import { useFetcher } from "react-router";
import type { AccountRow } from "~/lib/database.types";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { CURRENCIES, toMoneyString } from "~/lib/money";
import { ACCOUNT_TYPES } from "~/lib/validation";
import { ACCOUNT_TYPE_META, ColorPicker } from "../finance";
import { Dialog } from "../ui/dialog";
import { Button } from "../ui/button";
import { Field, Input, Select, Textarea } from "../ui/input";

export function AccountDialog({ open, onClose, account }: { open: boolean; onClose: () => void; account?: AccountRow | null }) {
  const { profile } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const editing = !!account;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Edit account" : "New account"}
      description="Balances are calculated from the opening balance plus all transactions."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="account-form" loading={fetcher.state !== "idle"}>
            {editing ? "Save changes" : "Create account"}
          </Button>
        </>
      }
    >
      <fetcher.Form id="account-form" method="post" action="/accounts" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={account.id} />}
        <Field label="Account name" error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={account?.name} placeholder="e.g. Main checking" autoFocus />}
        </Field>
        <Field label="Type" error={errors.account_type}>
          {(p) => (
            <Select {...p} name="account_type" defaultValue={account?.account_type ?? "checking"}>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_META[t].label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Institution" error={errors.institution}>
          {(p) => <Input {...p} name="institution" defaultValue={account?.institution ?? ""} placeholder="Optional" />}
        </Field>
        <Field label="Currency" error={errors.currency} hint={editing ? "Changing currency does not convert existing amounts." : undefined}>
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
        <Field label="Opening balance" error={errors.initial_balance} hint="Credit cards: enter what you owe as a negative number.">
          {(p) => <Input {...p} name="initial_balance" inputMode="decimal" className="tabular" defaultValue={account ? toMoneyString(account.initial_balance) : "0.00"} />}
        </Field>
        <div className="sm:col-span-2">
          <ColorPicker name="color" defaultValue={account?.color} />
        </div>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="notes" defaultValue={account?.notes ?? ""} rows={2} placeholder="Optional" />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}
