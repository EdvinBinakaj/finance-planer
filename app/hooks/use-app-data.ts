import { useCallback } from "react";
import { useRouteLoaderData } from "react-router";
import type { loader as appLoader } from "~/routes/app/layout";
import { formatMoney, type MoneyInput } from "~/lib/money";
import { formatDate } from "~/lib/dates";

export type AppData = Awaited<ReturnType<typeof appLoader>>;

/** Data from the protected layout loader (user, profile, preferences, accounts, categories). */
export function useAppData(): AppData {
  const d = useRouteLoaderData<typeof appLoader>("routes/app/layout");
  if (!d) throw new Error("useAppData must be used inside the app layout");
  return d;
}

/** Formatting bound to the user's preferences. */
export function useFormat() {
  const { profile, preferences } = useAppData();
  const money = useCallback(
    (v: MoneyInput, currency?: string | null, opts: { compact?: boolean; sign?: boolean } = {}) =>
      formatMoney(v, currency || profile.currency, { locale: preferences.numberFormat, ...opts }),
    [profile.currency, preferences.numberFormat],
  );
  const date = useCallback((v: string | null | undefined) => formatDate(v, preferences.dateFormat, preferences.numberFormat), [preferences.dateFormat, preferences.numberFormat]);
  return { money, date, currency: profile.currency, locale: preferences.numberFormat };
}
