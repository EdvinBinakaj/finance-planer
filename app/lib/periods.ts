import { addDays, addMonths, daysBetween, endOfMonth, endOfYear, startOfMonth, startOfYear, today } from "./dates";

export const RANGE_PRESETS = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "last_3m", label: "Last 3 months" },
  { value: "last_6m", label: "Last 6 months" },
  { value: "ytd", label: "Year to date" },
  { value: "last_12m", label: "Last 12 months" },
  { value: "last_year", label: "Last year" },
  { value: "custom", label: "Custom range" },
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number]["value"];

export type Period = {
  preset: RangePreset;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  label: string;
};

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Resolve ?range=&from=&to= into the current and the comparable previous period. */
export function resolvePeriod(params: URLSearchParams, fallback: RangePreset = "this_month"): Period {
  const now = today();
  const raw = params.get("range") as RangePreset | null;
  let preset: RangePreset = RANGE_PRESETS.some((p) => p.value === raw) ? raw! : fallback;
  let from: string;
  let to: string;
  switch (preset) {
    case "last_month":
      from = startOfMonth(addMonths(now, -1));
      to = endOfMonth(from);
      break;
    case "last_3m":
      from = startOfMonth(addMonths(now, -2));
      to = endOfMonth(now);
      break;
    case "last_6m":
      from = startOfMonth(addMonths(now, -5));
      to = endOfMonth(now);
      break;
    case "ytd":
      from = startOfYear(now);
      to = now;
      break;
    case "last_12m":
      from = startOfMonth(addMonths(now, -11));
      to = endOfMonth(now);
      break;
    case "last_year":
      from = startOfYear(addMonths(startOfYear(now), -12));
      to = endOfYear(from);
      break;
    case "custom": {
      const f = params.get("from");
      const t = params.get("to");
      if (isDate(f) && isDate(t) && f <= t && daysBetween(f, t) <= 3660) {
        from = f;
        to = t;
      } else {
        from = startOfMonth(now);
        to = endOfMonth(now);
      }
      break;
    }
    default:
      from = startOfMonth(now);
      to = endOfMonth(now);
  }
  // Previous period: same length immediately before (month-aligned when possible).
  let prevFrom: string;
  let prevTo: string;
  const wholeMonths = from === startOfMonth(from) && to === endOfMonth(to);
  if (wholeMonths) {
    const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
    prevFrom = addMonths(from, -months);
    prevTo = endOfMonth(addMonths(from, -1));
  } else if (preset === "ytd") {
    prevFrom = startOfYear(addMonths(from, -12));
    prevTo = addMonths(to, -12);
  } else {
    const len = daysBetween(from, to);
    prevTo = addDays(from, -1);
    prevFrom = addDays(prevTo, -len);
  }
  const label = RANGE_PRESETS.find((p) => p.value === preset)!.label;
  return { preset, from, to, prevFrom, prevTo, label };
}

export function pctChange(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return ((current - previous) / Math.abs(previous)) * 100;
}
