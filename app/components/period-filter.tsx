import { Form, useSubmit } from "react-router";
import { RANGE_PRESETS, type Period } from "~/lib/periods";
import { Input, Select } from "./ui/input";

/** GET form that keeps filters in the URL (shareable, bookmarkable). */
export function PeriodFilter({
  period,
  accounts,
  account,
  extra,
}: {
  period: Period;
  accounts?: { id: string; name: string }[];
  account?: string;
  extra?: React.ReactNode;
}) {
  const submit = useSubmit();
  return (
    <Form
      method="get"
      className="no-print flex flex-wrap items-center gap-2"
      onChange={(e) => submit(e.currentTarget, { replace: true, preventScrollReset: true })}
    >
      <div className="w-40">
        <Select name="range" defaultValue={period.preset} aria-label="Date range">
          {RANGE_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
      </div>
      {period.preset === "custom" && (
        <>
          <Input type="date" name="from" defaultValue={period.from} aria-label="From" className="w-38" />
          <Input type="date" name="to" defaultValue={period.to} aria-label="To" className="w-38" />
        </>
      )}
      {accounts && (
        <div className="w-44">
          <Select name="account" defaultValue={account ?? ""} aria-label="Account">
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {extra}
    </Form>
  );
}
