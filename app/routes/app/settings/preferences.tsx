import { useFetcher, data } from "react-router";
import type { Route } from "./+types/preferences";
import { getSupabase, getUser } from "~/lib/auth.server";
import { failDb, getProfile, invalid, ok, str } from "~/lib/finance.server";
import { DATE_FORMATS, LANGUAGES, NUMBER_FORMATS, parseForm, RegionalSchema } from "~/lib/validation";
import { CURRENCIES, formatMoney } from "~/lib/money";
import { formatDate, today } from "~/lib/dates";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Field, Select } from "~/components/ui/input";

export const meta: Route.MetaFunction = () => [{ title: "Preferences — Ledgerly" }];

const TIMEZONES = [
  "UTC", "Europe/London", "Europe/Berlin", "Europe/Paris", "Europe/Zurich", "Europe/Vienna", "Europe/Rome", "Europe/Madrid",
  "Europe/Amsterdam", "Europe/Stockholm", "Europe/Warsaw", "Europe/Belgrade", "Europe/Tirane", "Europe/Istanbul", "America/New_York",
  "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto", "America/Sao_Paulo", "America/Mexico_City",
  "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Asia/Shanghai", "Australia/Sydney", "Pacific/Auckland", "Africa/Johannesburg",
];

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  if (str(form.get("intent")) !== "regional") throw data("Unknown action", { status: 400 });
  const parsed = parseForm(RegionalSchema, form);
  if (!parsed.success) return invalid(parsed.errors, parsed.values);
  const { preferences } = await getProfile(supabase, user.id);
  const { error } = await supabase
    .from("profiles")
    .update({
      currency: parsed.data.currency,
      locale: parsed.data.locale,
      timezone: parsed.data.timezone,
      preferences: { ...preferences, dateFormat: parsed.data.dateFormat, numberFormat: parsed.data.numberFormat },
    })
    .eq("id", user.id);
  if (error) return failDb(error);
  return ok("Preferences saved");
}

export default function Preferences() {
  const { profile, preferences } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const errors = fieldErrors(fetcher.data);
  const tzs = TIMEZONES.includes(profile.timezone) ? TIMEZONES : [profile.timezone, ...TIMEZONES];
  return (
    <Card>
      <CardHeader title="Regional preferences" description="Currency, language and how numbers and dates are shown." />
      <CardBody>
        <fetcher.Form method="post" className="grid max-w-2xl gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="intent" value="regional" />
          <Field label="Default currency" error={errors.currency} hint="Totals, budgets and net worth use this currency. Accounts in other currencies are never mixed in.">
            {(p) => (
              <Select {...p} name="currency" defaultValue={profile.currency}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Language" error={errors.locale} hint="Used for month and day names.">
            {(p) => (
              <Select {...p} name="locale" defaultValue={profile.locale}>
                {LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Date format" error={errors.dateFormat}>
            {(p) => (
              <Select {...p} name="dateFormat" defaultValue={preferences.dateFormat}>
                {DATE_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {formatDate(today(), f)} ({f})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Number format" error={errors.numberFormat}>
            {(p) => (
              <Select {...p} name="numberFormat" defaultValue={preferences.numberFormat}>
                {NUMBER_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {formatMoney("1234567.89", profile.currency, { locale: f })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Timezone" error={errors.timezone} className="sm:col-span-2">
            {(p) => (
              <Select {...p} name="timezone" defaultValue={profile.timezone}>
                {tzs.map((t) => (
                  <option key={t} value={t}>
                    {t.replace("_", " ")}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" loading={fetcher.state !== "idle"}>
              Save preferences
            </Button>
          </div>
        </fetcher.Form>
      </CardBody>
    </Card>
  );
}
