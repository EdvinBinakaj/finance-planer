import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { INTL_LOCALE, normalizeLang, type Lang } from "~/lib/i18n";
import type { DateText } from "~/lib/dates";

/** Typed translation function for the current UI language. */
export function useT() {
  return useTranslation().t;
}

export function useLang(): Lang {
  return normalizeLang(useTranslation().i18n.language);
}

export function useIntlLocale(): string {
  return INTL_LOCALE[useLang()];
}

/**
 * Translates a message that came from the server: a translation key (with
 * optional interpolation params) or, for unknown text, the text itself.
 */
export function useMsg() {
  const { t } = useTranslation();
  return useCallback(
    (text: string | null | undefined, params?: Record<string, string | number>) => {
      if (!text) return "";
      // Dynamic key from the server: not statically typed by design.
      return t(text as never, { defaultValue: text, ...params } as never) as unknown as string;
    },
    [t],
  );
}

/** Month/weekday names and relative days from the translation files (see DateText). */
export function useDateText(): DateText {
  const { t } = useTranslation();
  return useMemo(() => {
    const months = t("dates.months").split("|");
    const weekdays = t("dates.weekdays").split("|");
    const parts = (d: Date) => ({
      day: d.getDate(),
      month: months[d.getMonth()],
      year: d.getFullYear(),
      yy: String(d.getFullYear() % 100).padStart(2, "0"),
      weekday: weekdays[d.getDay()],
    });
    return {
      month: (i) => months[i] ?? "",
      medium: (d) => t("dates.medium", parts(d)),
      dotted: (d) => t("dates.dotted", parts(d)),
      weekdayDay: (d) => t("dates.weekdayDay", parts(d)),
      monthYear: (d) => t("dates.monthYear", parts(d)),
      relative: (n) =>
        n === 0 ? t("dates.today") : n === 1 ? t("dates.tomorrow") : n === -1 ? t("dates.yesterday") : n > 0 ? t("dates.inDays", { count: n }) : t("dates.daysAgo", { count: -n }),
    };
  }, [t]);
}
