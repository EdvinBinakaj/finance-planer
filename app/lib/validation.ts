import { z } from "zod";
import { AppearanceSchema } from "./theme";

/**
 * Centralised validation. Every action parses FormData through one of these
 * schemas before touching the database. user_id is never accepted from the
 * browser: it is always derived from the authenticated session.
 */

const trimmed = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

export const uuid = z.uuid("validation.invalidId");
const optionalUuid = z
  .string()
  .optional()
  .transform((v) => (v && v !== "none" ? v : null))
  .pipe(z.uuid().nullable());

/** Money as a decimal string with at most 2 decimals (never a float). */
export const money = (opts: { allowZero?: boolean; allowNegative?: boolean } = {}) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, "").replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, ""))
    .refine((v) => /^-?\d{1,12}(\.\d{1,2})?$/.test(v), "validation.amountFormat")
    .refine((v) => opts.allowNegative || !v.startsWith("-"), "validation.amountNegative")
    .refine((v) => opts.allowZero || Number(v) !== 0, "validation.amountZero");

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const optionalDate = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .pipe(isoDate.nullable());
const currency = z.string().regex(/^[A-Z]{3}$/, "validation.currency");
const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .optional()
  .transform((v) => v ?? null);
const checkbox = z
  .string()
  .optional()
  .transform((v) => v === "on" || v === "true");

/* ---------- auth ---------- */

export const passwordSchema = z
  .string()
  .min(8, "validation.passwordMin")
  .max(72, "validation.passwordMax")
  .regex(/[A-Za-z]/, "validation.passwordLetter")
  .regex(/\d/, "validation.passwordNumber");

export const LoginSchema = z.object({
  email: z.email("validation.email").trim().toLowerCase(),
  password: z.string().min(1, "validation.passwordRequired"),
  remember: checkbox,
  redirectTo: z.string().optional(),
});

export const RegisterSchema = z
  .object({
    fullName: trimmed(80).min(2, "validation.fullName"),
    email: z.email("validation.email").trim().toLowerCase(),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, { path: ["confirmPassword"], message: "validation.passwordMismatch" });

export const ForgotPasswordSchema = z.object({ email: z.email("validation.email").trim().toLowerCase() });

export const ResetPasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, { path: ["confirmPassword"], message: "validation.passwordMismatch" });

export const ChangePasswordSchema = z
  .object({ currentPassword: z.string().min(1, "validation.currentPassword"), password: passwordSchema, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, { path: ["confirmPassword"], message: "validation.passwordMismatch" });

/* ---------- finance entities ---------- */

export const ACCOUNT_TYPES = ["checking", "savings", "cash", "credit_card", "investment", "other"] as const;
export const AccountSchema = z.object({
  name: trimmed(80).min(1, "validation.name"),
  account_type: z.enum(ACCOUNT_TYPES),
  institution: optionalText(80),
  currency,
  initial_balance: money({ allowZero: true, allowNegative: true }),
  color: hexColor,
  icon: optionalText(40),
  notes: optionalText(1000),
});

export const TransactionSchema = z
  .object({
    type: z.enum(["income", "expense", "transfer"]),
    description: trimmed(200).min(1, "validation.description"),
    amount: money(),
    account_id: uuid,
    transfer_account_id: optionalUuid,
    transfer_amount: z
      .string()
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(money().optional()),
    category_id: optionalUuid,
    transaction_date: isoDate,
    merchant: optionalText(120),
    payment_method: optionalText(40),
    reference_number: optionalText(80),
    notes: optionalText(2000),
  })
  .superRefine((d, ctx) => {
    if (d.type === "transfer") {
      if (!d.transfer_account_id) ctx.addIssue({ code: "custom", path: ["transfer_account_id"], message: "validation.transferTarget" });
      else if (d.transfer_account_id === d.account_id)
        ctx.addIssue({ code: "custom", path: ["transfer_account_id"], message: "validation.transferSame" });
    }
  })
  .transform((d): Omit<typeof d, "transfer_amount" | "category_id" | "transfer_account_id"> & {
    category_id: string | null;
    transfer_account_id: string | null;
    transfer_amount: string | null;
  } =>
    d.type === "transfer"
      ? { ...d, category_id: null, transfer_amount: d.transfer_amount ?? null }
      : { ...d, transfer_account_id: null, transfer_amount: null },
  );

export const CSV_IMPORT_LIMIT = 5000;
export const ImportRowSchema = z.object({
  date: isoDate,
  description: trimmed(200).min(1, "validation.missingDescription"),
  amount: money(),
  type: z.enum(["income", "expense"]),
  category: z.string().trim().optional(),
  merchant: optionalText(120),
  payment_method: optionalText(40),
  notes: optionalText(2000),
});

export const CategorySchema = z.object({
  name: trimmed(50).min(1, "validation.name"),
  type: z.enum(["income", "expense"]),
  color: hexColor,
  icon: optionalText(40),
});

export const BUDGET_PERIODS = ["weekly", "monthly", "quarterly", "yearly", "custom"] as const;
export const BudgetSchema = z
  .object({
    name: trimmed(80).min(1, "validation.name"),
    amount: money(),
    period: z.enum(BUDGET_PERIODS),
    category_id: optionalUuid,
    start_date: isoDate,
    end_date: optionalDate,
    alert_percentage: z.coerce.number().int().min(1).max(100),
  })
  .refine((d) => d.period !== "custom" || !!d.end_date, { path: ["end_date"], message: "validation.customEndDate" })
  .refine((d) => !d.end_date || d.end_date >= d.start_date, { path: ["end_date"], message: "validation.endAfterStart" });

export const FREQUENCIES = ["weekly", "biweekly", "monthly", "quarterly", "yearly"] as const;
export const RecurringSchema = z
  .object({
    name: trimmed(80).min(1, "validation.name"),
    amount: money(),
    type: z.enum(["income", "expense"]),
    frequency: z.enum(FREQUENCIES),
    account_id: uuid,
    category_id: optionalUuid,
    start_date: isoDate,
    next_due_date: optionalDate,
    end_date: optionalDate,
    auto_create_transaction: checkbox,
    is_active: checkbox,
    reminder_days: z.coerce.number().int().min(0).max(60),
    notes: optionalText(1000),
  })
  .refine((d) => !d.end_date || d.end_date >= d.start_date, { path: ["end_date"], message: "validation.endAfterStart" });

export const GoalSchema = z.object({
  name: trimmed(80).min(1, "validation.name"),
  description: optionalText(500),
  target_amount: money(),
  target_date: optionalDate,
  account_id: optionalUuid,
  color: hexColor,
  icon: optionalText(40),
  status: z.enum(["active", "paused", "completed"]).default("active"),
});

export const ContributionSchema = z.object({
  goal_id: uuid,
  amount: money({ allowNegative: true }),
  contribution_date: isoDate,
  from_account_id: optionalUuid,
  notes: optionalText(500),
});

export const DEBT_TYPES = ["loan", "credit_card", "mortgage", "student_loan", "auto_loan", "personal", "other"] as const;
export const DebtSchema = z
  .object({
    name: trimmed(80).min(1, "validation.name"),
    creditor: optionalText(80),
    debt_type: z.enum(DEBT_TYPES),
    original_amount: money(),
    current_balance: money({ allowZero: true }),
    interest_rate: z.string().trim().regex(/^\d{1,3}(\.\d{1,3})?$/, "validation.rate"),
    minimum_payment: money({ allowZero: true }),
    due_date: optionalDate,
    notes: optionalText(1000),
  })
  .refine((d) => Number(d.current_balance) <= Number(d.original_amount), {
    path: ["current_balance"],
    message: "validation.balanceExceeds",
  });

export const DebtPaymentSchema = z.object({
  debt_id: uuid,
  amount: money(),
  interest_portion: z
    .string()
    .optional()
    .transform((v) => (v ? v : "0"))
    .pipe(money({ allowZero: true })),
  payment_date: isoDate,
  account_id: optionalUuid,
  notes: optionalText(500),
});

export const PlanSchema = z
  .object({
    name: trimmed(80).min(1, "validation.name"),
    description: optionalText(1000),
    plan_type: z.enum(["monthly", "yearly", "custom"]),
    start_date: isoDate,
    end_date: optionalDate,
    status: z.enum(["active", "completed", "archived"]).default("active"),
  })
  .refine((d) => !d.end_date || d.end_date >= d.start_date, { path: ["end_date"], message: "validation.endAfterStart" });

export const PLANNED_TYPES = ["income", "expense", "savings", "purchase", "milestone"] as const;
export const PlannedItemSchema = z.object({
  plan_id: uuid,
  title: trimmed(120).min(1, "validation.title"),
  amount: money({ allowZero: true }),
  type: z.enum(PLANNED_TYPES),
  planned_date: isoDate,
  category_id: optionalUuid,
  account_id: optionalUuid,
  status: z.enum(["planned", "completed", "cancelled"]).default("planned"),
  notes: optionalText(1000),
});

export const ASSET_TYPES = ["property", "vehicle", "investment", "cash", "other"] as const;
export const AssetSchema = z.object({
  name: trimmed(80).min(1, "validation.name"),
  asset_type: z.enum(ASSET_TYPES),
  current_value: money({ allowZero: true }),
  currency,
  description: optionalText(1000),
});

export const AssetValueSchema = z.object({
  asset_id: uuid,
  value: money({ allowZero: true }),
  valued_on: isoDate,
});

export const NOTE_COLORS = ["default", "blue", "emerald", "amber", "rose", "violet"] as const;
export const NoteSchema = z.object({
  title: trimmed(120).min(1, "validation.title"),
  content: optionalText(20000),
  color: z.enum(NOTE_COLORS).default("default"),
  is_pinned: checkbox,
});

/* ---------- settings ---------- */

export const DATE_FORMATS = ["MMM d, yyyy", "dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd", "d. MMM yyyy"] as const;
export const NUMBER_FORMATS = ["en-US", "de-DE", "fr-FR", "de-CH", "en-IN"] as const;
export const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "de", label: "Deutsch" },
  { value: "sq", label: "Shqip" },
] as const;

export const DASHBOARD_WIDGETS = [
  "stats",
  "incomeExpenses",
  "balanceHistory",
  "spendingByCategory",
  "cashFlow",
  "budgetProgress",
  "savingsProgress",
  "upcomingBills",
  "recentTransactions",
] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];

export const PreferencesSchema = z.object({
  appearance: AppearanceSchema.default(AppearanceSchema.parse({})),
  dateFormat: z.enum(DATE_FORMATS).default("MMM d, yyyy"),
  numberFormat: z.enum(NUMBER_FORMATS).default("en-US"),
  dashboardWidgets: z.array(z.enum(DASHBOARD_WIDGETS)).default([...DASHBOARD_WIDGETS]),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export function parsePreferences(value: unknown): Preferences {
  const r = PreferencesSchema.safeParse(value ?? {});
  if (r.success) return r.data;
  // Recover field by field so one bad value never resets everything.
  const v = (value ?? {}) as Record<string, unknown>;
  const base = PreferencesSchema.parse({});
  for (const key of Object.keys(base) as (keyof Preferences)[]) {
    const single = PreferencesSchema.shape[key].safeParse(v[key]);
    if (single.success) (base as Record<string, unknown>)[key] = single.data;
  }
  return base;
}

export const ProfileSchema = z.object({ full_name: trimmed(80).min(2, "validation.fullName") });

export const RegionalSchema = z.object({
  currency,
  locale: z.enum(["en", "de", "sq"], "validation.language"),
  timezone: z.string().min(1).max(60),
  dateFormat: z.enum(DATE_FORMATS),
  numberFormat: z.enum(NUMBER_FORMATS),
});

/* ---------- helpers ---------- */

export type FieldErrors = Record<string, string[] | undefined>;

export function parseForm<T extends z.ZodType>(
  schema: T,
  formData: FormData,
): { success: true; data: z.output<T> } | { success: false; errors: FieldErrors; values: Record<string, string> } {
  const values: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") values[k] = v;
  const result = schema.safeParse(values);
  if (result.success) return { success: true, data: result.data };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "_form");
    // Our messages are translation keys; Zod's built-in English messages become a generic key.
    (errors[key] ??= []).push(issue.message.startsWith("validation.") ? issue.message : "validation.invalid");
  }
  return { success: false, errors, values };
}
