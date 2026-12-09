import { useState } from "react";
import { useFetcher } from "react-router";
import type { FinancialPlanRow } from "~/lib/database.types";
import { startOfMonth, today } from "~/lib/dates";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Dialog } from "../ui/dialog";
import { Button } from "../ui/button";
import { Field, Input, Select, Textarea } from "../ui/input";
import { useT } from "~/hooks/use-i18n";

export function PlanDialog({ open, onClose, plan, action }: { open: boolean; onClose: () => void; plan?: FinancialPlanRow | null; action?: string }) {
  const fetcher = useFetcher();
  const t = useT();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const [type, setType] = useState(plan?.plan_type ?? "monthly");
  const editing = !!plan;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? t("planning.form.editTitle") : t("planning.form.newTitle")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="plan-form" loading={fetcher.state !== "idle"}>
            {editing ? t("common.saveChanges") : t("planning.form.create")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="plan-form" method="post" action={action ?? "/planning"} className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={plan.id} />}
        <Field label={t("planning.form.name")} error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={plan?.name} placeholder={t("planning.form.namePlaceholder")} autoFocus />}
        </Field>
        <Field label={t("common.type")} error={errors.plan_type}>
          {(p) => (
            <Select {...p} name="plan_type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="monthly">{t("planning.types.monthly")}</option>
              <option value="yearly">{t("planning.types.yearly")}</option>
              <option value="custom">{t("planning.types.custom")}</option>
            </Select>
          )}
        </Field>
        <Field label={t("common.status")} error={errors.status}>
          {(p) => (
            <Select {...p} name="status" defaultValue={plan?.status ?? "active"}>
              <option value="active">{t("statuses.active")}</option>
              <option value="completed">{t("statuses.completed")}</option>
              <option value="archived">{t("statuses.archived")}</option>
            </Select>
          )}
        </Field>
        <Field label={type === "monthly" ? t("planning.form.month") : type === "yearly" ? t("planning.form.yearStarting") : t("common.startDate")} error={errors.start_date}>
          {(p) => <Input {...p} type="date" name="start_date" defaultValue={plan?.start_date ?? startOfMonth(today())} />}
        </Field>
        <Field label={t("common.endDate")} error={errors.end_date} hint={type === "custom" ? undefined : t("planning.form.endDateHint")}>
          {(p) => <Input {...p} type="date" name="end_date" defaultValue={plan?.end_date ?? ""} />}
        </Field>
        <Field label={t("common.description")} error={errors.description} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="description" rows={2} defaultValue={plan?.description ?? ""} />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

