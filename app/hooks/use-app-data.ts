import { useCallback } from "react";
import { useRouteLoaderData } from "react-router";
import type { loader as appLoader } from "~/routes/app/layout";
import { formatMoney, type MoneyInput } from "~/lib/money";
import { formatDate, formatMonthLabel, relativeDays } from "~/lib/dates";
import { useDateText, useIntlLocale } from "./use-i18n";

export type AppData = Awaited<ReturnType<typeof appLoader>>;

/** Data from the protected layout loader (user, profile, preferences, accounts, categories). */
export function useAppData(): AppData {
  const d = useRouteLoaderData<typeof appLoader>("routes/app/layout");
  if (!d) throw new Error("useAppData must be used inside the app layout");
  return d;
}

/** Formatting bound to the user's preferences. */
export function useFormat() {
  const { profile, preferences, today } = useAppData();
  const dateLocale = useIntlLocale();
  const dateText = useDateText();
  const money = useCallback(
    (v: MoneyInput, currency?: string | null, opts: { compact?: boolean; sign?: boolean } = {}) =>
      formatMoney(v, currency || profile.currency, { locale: preferences.numberFormat, ...opts }),
    [profile.currency, preferences.numberFormat],
  );
  // Month and weekday names follow the UI language; digits/separators follow the number format.
  const date = useCallback((v: string | null | undefined) => formatDate(v, preferences.dateFormat, dateText), [preferences.dateFormat, dateText]);
  const month = useCallback((key: string) => formatMonthLabel(key, dateText), [dateText]);
  const relative = useCallback((target: string) => relativeDays(target, today, dateText), [today, dateText]);
  return { money, date, month, relative, dateLocale, currency: profile.currency, locale: preferences.numberFormat };
}
