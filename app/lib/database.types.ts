/**
 * Supabase database types for the public schema.
 * Generated from the live PostgREST schema (OpenAPI) plus the
 * foundation migration in supabase/migrations. Regenerate with
 * `npx supabase gen types typescript --project-id <ref>` once the
 * Supabase CLI is linked; keep the shape below in sync.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Timestamps = { created_at: string; updated_at: string };

type Table<Row, Required extends keyof Row, Optional extends keyof Row = Exclude<keyof Row, Required>> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Pick<Row, Optional>>;
  Update: Partial<Row>;
  Relationships: [];
};

export type AccountType = "checking" | "savings" | "cash" | "credit_card" | "investment" | "other";
export type TransactionType = "income" | "expense" | "transfer";
export type CategoryType = "income" | "expense";
export type BudgetPeriod = "weekly" | "monthly" | "quarterly" | "yearly" | "custom";
export type Frequency = "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";
export type GoalStatus = "active" | "paused" | "completed";
export type DebtType = "loan" | "credit_card" | "mortgage" | "student_loan" | "auto_loan" | "personal" | "other";
export type DebtStatus = "active" | "paid_off";
export type PlanType = "monthly" | "yearly" | "custom";
export type PlanStatus = "active" | "completed" | "archived";
export type PlannedType = "income" | "expense" | "savings" | "purchase" | "milestone";
export type PlannedStatus = "planned" | "completed" | "cancelled";
export type AssetType = "property" | "vehicle" | "investment" | "cash" | "other";

/** NUMERIC columns arrive from PostgREST as JSON numbers; treat as Decimal inputs. */
type Numeric = number | string;

export type ProfileRow = {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  currency: string;
  locale: string;
  timezone: string;
  preferences: Json;
} & Timestamps;

export type AccountRow = {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  institution: string | null;
  currency: string;
  initial_balance: Numeric;
  color: string | null;
  icon: string | null;
  is_active: boolean;
  notes: string | null;
} & Timestamps;

export type CategoryRow = {
  id: string;
  user_id: string | null;
  name: string;
  type: CategoryType;
  icon: string | null;
  color: string | null;
  is_default: boolean;
  created_at: string;
};

export type TransactionRow = {
  id: string;
  user_id: string;
  account_id: string;
  category_id: string | null;
  type: TransactionType;
  amount: Numeric;
  description: string;
  transaction_date: string;
  notes: string | null;
  merchant: string | null;
  payment_method: string | null;
  reference_number: string | null;
  transfer_account_id: string | null;
  transfer_amount: Numeric | null;
  is_recurring: boolean;
  recurring_payment_id: string | null;
} & Timestamps;

export type BudgetRow = {
  id: string;
  user_id: string;
  category_id: string | null;
  name: string;
  amount: Numeric;
  period: BudgetPeriod;
  start_date: string;
  end_date: string | null;
  alert_percentage: number;
} & Timestamps;

export type RecurringPaymentRow = {
  id: string;
  user_id: string;
  account_id: string;
  category_id: string | null;
  name: string;
  amount: Numeric;
  type: "income" | "expense";
  frequency: Frequency;
  start_date: string;
  next_due_date: string | null;
  end_date: string | null;
  is_active: boolean;
  auto_create_transaction: boolean;
  notes: string | null;
  reminder_days: number;
} & Timestamps;

export type SavingsGoalRow = {
  id: string;
  user_id: string;
  account_id: string | null;
  name: string;
  description: string | null;
  target_amount: Numeric;
  current_amount: Numeric;
  target_date: string | null;
  color: string | null;
  icon: string | null;
  status: GoalStatus;
} & Timestamps;

export type SavingsContributionRow = {
  id: string;
  user_id: string;
  goal_id: string;
  amount: Numeric;
  contribution_date: string;
  notes: string | null;
  transaction_id: string | null;
  created_at: string;
};

export type DebtRow = {
  id: string;
  user_id: string;
  name: string;
  creditor: string | null;
  debt_type: DebtType;
  original_amount: Numeric;
  remaining_amount: Numeric;
  interest_rate: Numeric;
  minimum_payment: Numeric;
  due_date: string | null;
  notes: string | null;
  status: DebtStatus;
  paid_before_tracking: Numeric;
} & Timestamps;

export type DebtPaymentRow = {
  id: string;
  user_id: string;
  debt_id: string;
  account_id: string | null;
  amount: Numeric;
  interest_portion: Numeric;
  payment_date: string;
  notes: string | null;
  transaction_id: string | null;
  created_at: string;
};

export type FinancialPlanRow = {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  plan_type: PlanType;
  start_date: string;
  end_date: string | null;
  status: PlanStatus;
} & Timestamps;

export type PlannedTransactionRow = {
  id: string;
  user_id: string;
  plan_id: string | null;
  category_id: string | null;
  account_id: string | null;
  title: string;
  amount: Numeric;
  type: PlannedType;
  planned_date: string;
  status: PlannedStatus;
  notes: string | null;
} & Timestamps;

export type AssetRow = {
  id: string;
  user_id: string;
  name: string;
  asset_type: AssetType;
  current_value: Numeric;
  currency: string;
  description: string | null;
} & Timestamps;

export type AssetValuationRow = {
  id: string;
  user_id: string;
  asset_id: string;
  value: Numeric;
  valued_on: string;
  created_at: string;
};

export type NetWorthSnapshotRow = {
  id: string;
  user_id: string;
  snapshot_date: string;
  total_assets: Numeric;
  total_liabilities: Numeric;
  net_worth: Numeric | null;
  created_at: string;
};

export type FinancialNoteRow = {
  id: string;
  user_id: string;
  title: string;
  content: string | null;
  color: string | null;
  is_pinned: boolean;
} & Timestamps;

type Fn<Args, Returns> = { Args: Args; Returns: Returns };

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow, "id">;
      accounts: Table<AccountRow, "user_id" | "name" | "account_type">;
      categories: Table<CategoryRow, "name" | "type">;
      transactions: Table<TransactionRow, "user_id" | "account_id" | "type" | "amount" | "description">;
      budgets: Table<BudgetRow, "user_id" | "name" | "amount" | "start_date">;
      recurring_payments: Table<RecurringPaymentRow, "user_id" | "account_id" | "name" | "amount" | "type" | "frequency" | "start_date">;
      savings_goals: Table<SavingsGoalRow, "user_id" | "name" | "target_amount">;
      savings_contributions: Table<SavingsContributionRow, "user_id" | "goal_id" | "amount">;
      debts: Table<DebtRow, "user_id" | "name" | "original_amount" | "remaining_amount">;
      debt_payments: Table<DebtPaymentRow, "user_id" | "debt_id" | "amount">;
      financial_plans: Table<FinancialPlanRow, "user_id" | "name" | "start_date">;
      planned_transactions: Table<PlannedTransactionRow, "user_id" | "title" | "amount" | "type" | "planned_date">;
      assets: Table<AssetRow, "user_id" | "name">;
      asset_valuations: Table<AssetValuationRow, "asset_id" | "value">;
      net_worth_snapshots: Table<NetWorthSnapshotRow, "user_id">;
      financial_notes: Table<FinancialNoteRow, "user_id" | "title">;
    };
    Views: { [_ in never]: never };
    Functions: {
      ensure_my_profile: Fn<Record<string, never>, undefined>;
      account_balances: Fn<{ p_as_of?: string }, { account_id: string; balance: Numeric }[]>;
      cashflow_by_month: Fn<
        { p_start: string; p_end: string; p_account?: string },
        { month: string; currency: string; income: Numeric; expense: Numeric }[]
      >;
      category_totals: Fn<
        { p_start: string; p_end: string; p_type?: string; p_account?: string },
        { category_id: string | null; currency: string; total: Numeric; tx_count: number }[]
      >;
      balance_history: Fn<
        { p_start: string; p_end: string; p_account?: string },
        { month: string; account_id: string; currency: string; balance: Numeric }[]
      >;
      budget_progress: Fn<{ p_on?: string }, { budget_id: string; window_start: string; window_end: string; spent: Numeric }[]>;
      budget_history: Fn<
        { p_budget: string; p_periods?: number },
        { window_start: string; window_end: string; spent: Numeric; budget_amount: Numeric }[]
      >;
      net_worth_now: Fn<Record<string, never>, { total_assets: Numeric; total_liabilities: Numeric }[]>;
      capture_net_worth_snapshot: Fn<Record<string, never>, string>;
      record_debt_payment: Fn<
        { p_debt: string; p_amount: Numeric; p_date: string; p_account?: string; p_interest?: Numeric; p_notes?: string },
        string
      >;
      delete_debt_payment: Fn<{ p_payment: string }, undefined>;
      add_savings_contribution: Fn<
        { p_goal: string; p_amount: Numeric; p_date: string; p_from_account?: string; p_notes?: string },
        string
      >;
      delete_savings_contribution: Fn<{ p_contribution: string }, undefined>;
      record_asset_value: Fn<{ p_asset: string; p_value: Numeric; p_date?: string }, undefined>;
      delete_category: Fn<{ p_category: string }, undefined>;
      delete_savings_goal: Fn<{ p_goal: string }, undefined>;
      delete_debt: Fn<{ p_debt: string }, undefined>;
      delete_financial_plan: Fn<{ p_plan: string }, undefined>;
      import_transactions: Fn<{ p_rows: Json }, number>;
      next_occurrence: Fn<{ p_date: string; p_freq: string; p_anchor: string }, string>;
      generate_my_recurring: Fn<{ p_until?: string }, number>;
      generate_all_recurring: Fn<Record<string, never>, number>;
      delete_my_data: Fn<Record<string, never>, undefined>;
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
