import Decimal from "decimal.js";

/**
 * Decimal-safe money helpers. Never add money with JS floats.
 * Amounts arrive from PostgREST as numbers or strings (NUMERIC);
 * every arithmetic step goes through Decimal.
 */
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_EVEN });

export type MoneyInput = Decimal.Value | null | undefined;

export function dec(v: MoneyInput): Decimal {
  if (v === null || v === undefined || v === "") return new Decimal(0);
  try {
    return new Decimal(v);
  } catch {
    return new Decimal(0);
  }
}

export function sum(values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(dec(v)), new Decimal(0));
}

/** Serialize for transport/DB: fixed 2-decimal string. */
export function toMoneyString(v: MoneyInput): string {
  return dec(v).toFixed(2);
}

/** Number for charts only (display), never for further arithmetic. */
export function toChartNumber(v: MoneyInput): number {
  return dec(v).toDecimalPlaces(2).toNumber();
}

export function percent(part: MoneyInput, whole: MoneyInput): number {
  const w = dec(whole);
  if (w.isZero()) return 0;
  return dec(part).div(w).times(100).toDecimalPlaces(1).toNumber();
}

export type NumberFormatPref = "en-US" | "de-DE" | "fr-FR" | "en-IN" | "de-CH";

const fmtCache = new Map<string, Intl.NumberFormat>();
function getFmt(locale: string, currency: string, compact: boolean, sign: boolean) {
  const key = `${locale}|${currency}|${compact}|${sign}`;
  let f = fmtCache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        notation: compact ? "compact" : "standard",
        maximumFractionDigits: compact ? 1 : 2,
        minimumFractionDigits: compact ? 0 : 2,
        signDisplay: sign ? "exceptZero" : "auto",
      });
    } catch {
      f = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
    }
    fmtCache.set(key, f);
  }
  return f;
}

export function formatMoney(
  v: MoneyInput,
  currency = "USD",
  opts: { locale?: string; compact?: boolean; sign?: boolean } = {},
): string {
  const d = dec(v);
  // Intl accepts string input in modern runtimes and keeps full precision.
  // Compact notation only helps for large values; small ones keep their cents (€0.30, not €0.3).
  const compact = !!opts.compact && d.abs().gte(1000);
  const fmt = getFmt(opts.locale ?? "en-US", currency || "USD", compact, !!opts.sign);
  return fmt.format(d.toFixed(2) as unknown as number);
}

export const CURRENCIES = ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "SEK", "NOK", "DKK", "PLN", "CZK", "INR", "BRL", "MXN", "ALL", "TRY", "ZAR", "SGD", "NZD"] as const;

/** Sums balances in the base currency; other currencies are reported separately (never mixed without FX). */
export function totalsByCurrency(accounts: { currency: string; balance: MoneyInput }[], base: string) {
  let total = dec(0);
  const other = new Map<string, ReturnType<typeof dec>>();
  for (const a of accounts) {
    if (a.currency === base) total = total.plus(dec(a.balance));
    else other.set(a.currency, (other.get(a.currency) ?? dec(0)).plus(dec(a.balance)));
  }
  return {
    total: total.toFixed(2),
    otherCurrencies: [...other.entries()].map(([currency, v]) => ({ currency, total: v.toFixed(2) })),
  };
}
