import { useState } from "react";
import { useFetcher } from "react-router";
import type { FinancialPlanRow } from "~/lib/database.types";
import { startOfMonth, today } from "~/lib/dates";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Dialog } from "../ui/dialog";
import { Button } from "../ui/button";
import { Field, Input, Select, Textarea } from "../ui/input";

export function PlanDialog({ open, onClose, plan, action }: { open: boolean; onClose: () => void; plan?: FinancialPlanRow | null; action?: string }) {
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const [type, setType] = useState(plan?.plan_type ?? "monthly");
  const editing = !!plan;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? "Edit plan" : "New financial plan"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="plan-form" loading={fetcher.state !== "idle"}>
            {editing ? "Save changes" : "Create plan"}
          </Button>
        </>
      }
    >
      <fetcher.Form id="plan-form" method="post" action={action ?? "/planning"} className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={plan.id} />}
        <Field label="Plan name" error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={plan?.name} placeholder="e.g. 2027 budget plan" autoFocus />}
        </Field>
        <Field label="Type" error={errors.plan_type}>
          {(p) => (
            <Select {...p} name="plan_type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
              <option value="custom">Custom period</option>
            </Select>
          )}
        </Field>
        <Field label="Status" error={errors.status}>
          {(p) => (
            <Select {...p} name="status" defaultValue={plan?.status ?? "active"}>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </Select>
          )}
        </Field>
        <Field label={type === "monthly" ? "Month" : type === "yearly" ? "Year starting" : "Start date"} error={errors.start_date}>
          {(p) => <Input {...p} type="date" name="start_date" defaultValue={plan?.start_date ?? startOfMonth(today())} />}
        </Field>
        <Field label="End date" error={errors.end_date} hint={type === "custom" ? undefined : "Defaults to the end of the month / year"}>
          {(p) => <Input {...p} type="date" name="end_date" defaultValue={plan?.end_date ?? ""} />}
        </Field>
        <Field label="Description" error={errors.description} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="description" rows={2} defaultValue={plan?.description ?? ""} />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

