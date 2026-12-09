/** Date helpers working on ISO date strings (YYYY-MM-DD) to avoid TZ drift. */

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function today(): string {
  return toISODate(new Date());
}

/** Today's date in an IANA timezone (falls back to the server's local date). */
export function todayIn(timeZone: string | null | undefined): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return today();
  }
}

/** Current hour (0-23) in an IANA timezone. */
export function hourIn(timeZone: string | null | undefined): number {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { timeZone: timeZone || undefined, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  } catch {
    return new Date().getHours();
  }
}

export function addDays(s: string, n: number): string {
  const d = parseISODate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

export function addMonths(s: string, n: number): string {
  const d = parseISODate(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISODate(d);
}

export function startOfMonth(s: string): string {
  return s.slice(0, 7) + "-01";
}
export function endOfMonth(s: string): string {
  const d = parseISODate(startOfMonth(s));
  return toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}
export function startOfYear(s: string): string {
  return s.slice(0, 4) + "-01-01";
}
export function endOfYear(s: string): string {
  return s.slice(0, 4) + "-12-31";
}
export function startOfWeek(s: string): string {
  const d = parseISODate(s);
  const diff = (d.getDay() + 6) % 7; // Monday start
  d.setDate(d.getDate() - diff);
  return toISODate(d);
}
export function startOfQuarter(s: string): string {
  const d = parseISODate(s);
  const q = Math.floor(d.getMonth() / 3) * 3;
  return toISODate(new Date(d.getFullYear(), q, 1));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000);
}

export function monthKey(s: string): string {
  return s.slice(0, 7);
}

/** List of YYYY-MM keys from start to end inclusive. */
export function monthRange(start: string, end: string): string[] {
  const out: string[] = [];
  let cur = startOfMonth(start);
  const last = startOfMonth(end);
  while (cur <= last && out.length < 240) {
    out.push(cur.slice(0, 7));
    cur = addMonths(cur, 1);
  }
  return out;
}

export type DateFormatPref = "MMM d, yyyy" | "dd/MM/yyyy" | "MM/dd/yyyy" | "yyyy-MM-dd" | "d. MMM yyyy";

/**
 * Language-specific date wording. Built from the translation files (not from
 * Intl) so the server and every browser render identical text — some browsers
 * ship without locale data for e.g. Albanian and would silently fall back.
 */
export type DateText = {
  /** Short month name, 0-11. */
  month: (index: number) => string;
  /** e.g. "Dec 9, 2026" / "9. Dez. 2026" / "9 dhj 2026" */
  medium: (d: Date) => string;
  /** e.g. "9. Dec 2026" */
  dotted: (d: Date) => string;
  /** e.g. "Wed, Dec 9" */
  weekdayDay: (d: Date) => string;
  /** e.g. "Dec 26" */
  monthYear: (d: Date) => string;
  /** "Today", "In 3 days", "2 days ago" … */
  relative: (days: number) => string;
};

export function formatDate(s: string | null | undefined, pref: DateFormatPref, text: DateText): string {
  if (!s) return "—";
  const d = parseISODate(s);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  switch (pref) {
    case "dd/MM/yyyy":
      return `${dd}/${mm}/${yyyy}`;
    case "MM/dd/yyyy":
      return `${mm}/${dd}/${yyyy}`;
    case "yyyy-MM-dd":
      return `${yyyy}-${mm}-${dd}`;
    case "d. MMM yyyy":
      return text.dotted(d);
    default:
      return text.medium(d);
  }
}

export function formatMonthLabel(key: string, text: DateText): string {
  return text.monthYear(parseISODate(key + "-01"));
}

/** "Today", "Tomorrow", "In 3 days", "2 days ago" in the UI language. */
export function relativeDays(target: string, from: string, text: DateText): string {
  return text.relative(daysBetween(from, target));
}
