import { useFetcher, data } from "react-router";
import type { Route } from "./+types/preferences";
import { getSupabase, getUser } from "~/lib/auth.server";
import { failDb, getProfile, invalid, ok, str } from "~/lib/finance.server";
import { DATE_FORMATS, LANGUAGES, NUMBER_FORMATS, parseForm, RegionalSchema } from "~/lib/validation";
import { CURRENCIES, formatMoney } from "~/lib/money";
import { formatDate } from "~/lib/dates";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Field, Select } from "~/components/ui/input";
import { useDateText, useT } from "~/hooks/use-i18n";
import { normalizeLang } from "~/lib/i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "settings.tabs.preferences");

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
  if (str(form.get("intent")) !== "regional") throw data("errors.unknownAction", { status: 400 });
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
  return ok("settings.preferences.msg.saved");
}

export default function Preferences() {
  const t = useT();
  const { profile, preferences, today: previewDay } = useAppData();
  const dateText = useDateText();
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const errors = fieldErrors(fetcher.data);
  const tzs = TIMEZONES.includes(profile.timezone) ? TIMEZONES : [profile.timezone, ...TIMEZONES];
  return (
    <Card>
      <CardHeader title={t("settings.preferences.title")} description={t("settings.preferences.description")} />
      <CardBody>
        <fetcher.Form method="post" className="grid max-w-2xl gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="intent" value="regional" />
          <Field label={t("settings.preferences.currency")} error={errors.currency} hint={t("settings.preferences.currencyHint")}>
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
          <Field label={t("common.language")} error={errors.locale} hint={t("settings.preferences.languageHint")}>
            {(p) => (
              <Select {...p} name="locale" defaultValue={normalizeLang(profile.locale)}>
                {LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("settings.preferences.dateFormat")} error={errors.dateFormat}>
            {(p) => (
              <Select {...p} name="dateFormat" defaultValue={preferences.dateFormat}>
                {DATE_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {formatDate(previewDay, f, dateText)} ({f})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("settings.preferences.numberFormat")} error={errors.numberFormat}>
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
          <Field label={t("settings.preferences.timezone")} error={errors.timezone} className="sm:col-span-2">
            {(p) => (
              <Select {...p} name="timezone" defaultValue={profile.timezone}>
                {tzs.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace("_", " ")}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" loading={fetcher.state !== "idle"}>
              {t("settings.preferences.save")}
            </Button>
          </div>
        </fetcher.Form>
      </CardBody>
    </Card>
  );
}
