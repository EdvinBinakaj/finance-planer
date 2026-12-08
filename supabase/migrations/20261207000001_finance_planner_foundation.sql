-- =====================================================================
-- Finance Planner – foundation migration
-- =====================================================================
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- Safe to re-run: every statement is idempotent.
--
-- Why this migration exists (problems found while inspecting the schema):
--
--  1. Missing table privileges. The API roles had no GRANTs on the 15
--     finance tables (even service_role got "permission denied"), so the
--     app could not read or write anything. We grant CRUD to
--     `authenticated` (RLS still applies) and to `service_role`.
--     `anon` gets nothing.
--
--  2. Unknown RLS policies / triggers / CHECK constraints. They are not
--     visible through the REST API, and stale or permissive ones would
--     break user isolation or double-count money. This migration
--     normalises them: it drops every existing policy, user-defined
--     trigger and CHECK constraint on the finance tables and recreates
--     a single documented set. Rows already in the tables are untouched;
--     CHECK constraints are added NOT VALID so existing rows never block
--     the migration but every new/changed row is validated.
--
--  3. Derived values stored as plain columns
--     (savings_goals.current_amount, debts.remaining_amount,
--     net_worth_snapshots.net_worth). They are now maintained exclusively
--     by triggers from their source rows, so they can never drift or be
--     double-counted.
--
-- Additions:
--   * profiles.preferences (jsonb)        – appearance, formats, dashboard widgets
--   * transactions.transfer_amount        – destination amount for cross-currency transfers
--   * transactions.recurring_payment_id   – FK + unique (payment, date) = idempotent generation
--   * recurring_payments.reminder_days
--   * savings_contributions.transaction_id / debt_payments.transaction_id
--   * debt_payments.interest_portion, debts.paid_before_tracking
--   * asset_valuations table (asset value history)
--   * unique (user_id, snapshot_date) on net_worth_snapshots
--   * RPC functions for every multi-record operation (atomic)
--   * pg_cron job that generates recurring transactions daily
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. New columns and tables
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists preferences jsonb not null default '{}'::jsonb;

alter table public.transactions add column if not exists transfer_amount numeric(14,2);
alter table public.recurring_payments add column if not exists reminder_days integer not null default 3;
alter table public.savings_contributions add column if not exists transaction_id uuid;
alter table public.debt_payments add column if not exists transaction_id uuid;
alter table public.debt_payments add column if not exists interest_portion numeric(14,2) not null default 0;
alter table public.debts add column if not exists paid_before_tracking numeric(14,2) not null default 0;

create table if not exists public.asset_valuations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  value numeric(14,2) not null,
  valued_on date not null default current_date,
  created_at timestamptz not null default now(),
  unique (asset_id, valued_on)
);
create index if not exists asset_valuations_asset_idx on public.asset_valuations (asset_id, valued_on);

-- user_id defaults to the caller (the app still sends it explicitly; RLS verifies it)
do $$
declare t text;
begin
  foreach t in array array['accounts','categories','transactions','budgets','recurring_payments','savings_goals',
    'savings_contributions','debts','debt_payments','financial_plans','planned_transactions','assets',
    'net_worth_snapshots','financial_notes']
  loop
    execute format('alter table public.%I alter column user_id set default auth.uid()', t);
  end loop;
end $$;

-- Foreign keys added only where missing
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_recurring_payment_id_fkey') then
    alter table public.transactions add constraint transactions_recurring_payment_id_fkey
      foreign key (recurring_payment_id) references public.recurring_payments (id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'savings_contributions_transaction_id_fkey') then
    alter table public.savings_contributions add constraint savings_contributions_transaction_id_fkey
      foreign key (transaction_id) references public.transactions (id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'debt_payments_transaction_id_fkey') then
    alter table public.debt_payments add constraint debt_payments_transaction_id_fkey
      foreign key (transaction_id) references public.transactions (id) on delete set null;
  end if;
end $$;

-- Every user-owned table cascades when the auth user is deleted
do $$
declare t text;
begin
  foreach t in array array['accounts','categories','transactions','budgets','recurring_payments','savings_goals',
    'savings_contributions','debts','debt_payments','financial_plans','planned_transactions','assets',
    'net_worth_snapshots','financial_notes']
  loop
    if not exists (
      select 1 from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.conrelid = format('public.%I', t)::regclass and c.contype = 'f' and a.attname = 'user_id'
    ) then
      execute format('alter table public.%I add constraint %I foreign key (user_id) references auth.users(id) on delete cascade not valid',
        t, t || '_user_id_fkey');
    end if;
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'f') then
    alter table public.profiles add constraint profiles_id_fkey foreign key (id) references auth.users(id) on delete cascade not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Indexes
-- ---------------------------------------------------------------------
create unique index if not exists transactions_recurring_once_idx
  on public.transactions (recurring_payment_id, transaction_date) where recurring_payment_id is not null;
create index if not exists transactions_user_date_idx on public.transactions (user_id, transaction_date desc);
create index if not exists transactions_account_idx on public.transactions (account_id);
create index if not exists transactions_transfer_account_idx on public.transactions (transfer_account_id) where transfer_account_id is not null;
create index if not exists transactions_category_idx on public.transactions (category_id);
create unique index if not exists net_worth_snapshots_user_date_idx on public.net_worth_snapshots (user_id, snapshot_date);
create index if not exists accounts_user_idx on public.accounts (user_id);
create index if not exists categories_user_idx on public.categories (user_id);
create index if not exists budgets_user_idx on public.budgets (user_id);
create index if not exists recurring_user_due_idx on public.recurring_payments (user_id, next_due_date);
create index if not exists savings_contributions_goal_idx on public.savings_contributions (goal_id);
create index if not exists debt_payments_debt_idx on public.debt_payments (debt_id);
create index if not exists planned_transactions_plan_idx on public.planned_transactions (plan_id);

-- ---------------------------------------------------------------------
-- 2. Normalise CHECK constraints
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.conname, cl.relname from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'public' and c.contype = 'c'
      and cl.relname in ('profiles','accounts','categories','transactions','budgets','recurring_payments','savings_goals',
        'savings_contributions','debts','debt_payments','financial_plans','planned_transactions','assets',
        'net_worth_snapshots','financial_notes','asset_valuations')
  loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end $$;

alter table public.accounts add constraint fp_accounts_type check (account_type in ('checking','savings','cash','credit_card','investment','other')) not valid;
alter table public.accounts add constraint fp_accounts_currency check (currency ~ '^[A-Z]{3}$') not valid;
alter table public.accounts add constraint fp_accounts_name check (length(trim(name)) between 1 and 80) not valid;
alter table public.categories add constraint fp_categories_type check (type in ('income','expense')) not valid;
alter table public.transactions add constraint fp_transactions_type check (type in ('income','expense','transfer')) not valid;
alter table public.transactions add constraint fp_transactions_amount check (amount > 0) not valid;
alter table public.transactions add constraint fp_transactions_transfer_amount check (transfer_amount is null or transfer_amount > 0) not valid;
alter table public.transactions add constraint fp_transactions_transfer_shape check (
  (type = 'transfer' and transfer_account_id is not null and transfer_account_id <> account_id)
  or (type <> 'transfer' and transfer_account_id is null and transfer_amount is null)) not valid;
alter table public.budgets add constraint fp_budgets_period check (period in ('weekly','monthly','quarterly','yearly','custom')) not valid;
alter table public.budgets add constraint fp_budgets_amount check (amount > 0) not valid;
alter table public.budgets add constraint fp_budgets_alert check (alert_percentage between 1 and 100) not valid;
alter table public.budgets add constraint fp_budgets_custom check (period <> 'custom' or end_date is not null) not valid;
alter table public.recurring_payments add constraint fp_recurring_type check (type in ('income','expense')) not valid;
alter table public.recurring_payments add constraint fp_recurring_frequency check (frequency in ('weekly','biweekly','monthly','quarterly','yearly')) not valid;
alter table public.recurring_payments add constraint fp_recurring_amount check (amount > 0) not valid;
alter table public.savings_goals add constraint fp_goals_status check (status in ('active','paused','completed')) not valid;
alter table public.savings_goals add constraint fp_goals_target check (target_amount > 0) not valid;
alter table public.savings_contributions add constraint fp_contrib_amount check (amount <> 0) not valid;
alter table public.debts add constraint fp_debts_type check (debt_type in ('loan','credit_card','mortgage','student_loan','auto_loan','personal','other')) not valid;
alter table public.debts add constraint fp_debts_status check (status in ('active','paid_off')) not valid;
alter table public.debts add constraint fp_debts_amounts check (original_amount > 0 and interest_rate >= 0 and minimum_payment >= 0 and paid_before_tracking >= 0) not valid;
alter table public.debt_payments add constraint fp_debt_payments_amount check (amount > 0 and interest_portion >= 0 and interest_portion <= amount) not valid;
alter table public.financial_plans add constraint fp_plans_type check (plan_type in ('monthly','yearly','custom')) not valid;
alter table public.financial_plans add constraint fp_plans_status check (status in ('active','completed','archived')) not valid;
alter table public.planned_transactions add constraint fp_planned_type check (type in ('income','expense','savings','purchase','milestone')) not valid;
alter table public.planned_transactions add constraint fp_planned_status check (status in ('planned','completed','cancelled')) not valid;
alter table public.planned_transactions add constraint fp_planned_amount check (amount >= 0) not valid;
alter table public.assets add constraint fp_assets_type check (asset_type in ('property','vehicle','investment','cash','other')) not valid;
alter table public.assets add constraint fp_assets_value check (current_value >= 0) not valid;
alter table public.profiles add constraint fp_profiles_currency check (currency ~ '^[A-Z]{3}$') not valid;

-- ---------------------------------------------------------------------
-- 3. Normalise triggers
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select t.tgname, cl.relname from pg_trigger t
    join pg_class cl on cl.oid = t.tgrelid
    join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'public' and not t.tgisinternal
      and cl.relname in ('profiles','accounts','categories','transactions','budgets','recurring_payments','savings_goals',
        'savings_contributions','debts','debt_payments','financial_plans','planned_transactions','assets',
        'net_worth_snapshots','financial_notes','asset_valuations')
  loop
    execute format('drop trigger %I on public.%I', r.tgname, r.relname);
  end loop;
end $$;

create or replace function public.fp_touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','accounts','transactions','budgets','recurring_payments','savings_goals','debts',
    'financial_plans','planned_transactions','assets','financial_notes']
  loop
    execute format('create trigger fp_touch_updated_at before update on public.%I for each row execute function public.fp_touch_updated_at()', t);
  end loop;
end $$;

-- Savings goal current_amount = sum of its contributions (single source of truth)
create or replace function public.fp_goal_compute_current() returns trigger
language plpgsql set search_path = public as $$
begin
  new.current_amount := coalesce((select sum(amount) from public.savings_contributions where goal_id = new.id), 0);
  return new;
end $$;
create trigger fp_goal_compute_current before insert or update on public.savings_goals
  for each row execute function public.fp_goal_compute_current();

create or replace function public.fp_contribution_touch_goal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') then update public.savings_goals set updated_at = now() where id = old.goal_id; end if;
  if tg_op in ('INSERT','UPDATE') then update public.savings_goals set updated_at = now() where id = new.goal_id; end if;
  return null;
end $$;
create trigger fp_contribution_touch_goal after insert or update or delete on public.savings_contributions
  for each row execute function public.fp_contribution_touch_goal();

-- Debt remaining_amount = original - paid_before_tracking - principal of recorded payments
create or replace function public.fp_debt_compute_remaining() returns trigger
language plpgsql set search_path = public as $$
declare paid numeric;
begin
  paid := coalesce((select sum(amount - interest_portion) from public.debt_payments where debt_id = new.id), 0);
  new.remaining_amount := greatest(new.original_amount - new.paid_before_tracking - paid, 0);
  if new.remaining_amount = 0 then
    new.status := 'paid_off';
  elsif new.status = 'paid_off' then
    new.status := 'active';
  end if;
  return new;
end $$;
create trigger fp_debt_compute_remaining before insert or update on public.debts
  for each row execute function public.fp_debt_compute_remaining();

create or replace function public.fp_payment_touch_debt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') then update public.debts set updated_at = now() where id = old.debt_id; end if;
  if tg_op in ('INSERT','UPDATE') then update public.debts set updated_at = now() where id = new.debt_id; end if;
  return null;
end $$;
create trigger fp_payment_touch_debt after insert or update or delete on public.debt_payments
  for each row execute function public.fp_payment_touch_debt();

-- net_worth = assets - liabilities (only if the column is not already GENERATED)
create or replace function public.fp_snapshot_net_worth() returns trigger
language plpgsql set search_path = public as $$
begin
  new.net_worth := new.total_assets - new.total_liabilities;
  return new;
end $$;
do $$
begin
  if exists (select 1 from pg_attribute where attrelid = 'public.net_worth_snapshots'::regclass
             and attname = 'net_worth' and attgenerated = '') then
    create trigger fp_snapshot_net_worth before insert or update on public.net_worth_snapshots
      for each row execute function public.fp_snapshot_net_worth();
  end if;
end $$;

-- Asset value history: every value change is recorded (one row per asset per day)
create or replace function public.fp_asset_record_value() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.current_value is distinct from old.current_value then
    insert into public.asset_valuations (user_id, asset_id, value, valued_on)
    values (new.user_id, new.id, new.current_value, current_date)
    on conflict (asset_id, valued_on) do update set value = excluded.value;
  end if;
  return null;
end $$;
create trigger fp_asset_record_value after insert or update of current_value on public.assets
  for each row execute function public.fp_asset_record_value();

-- ---------------------------------------------------------------------
-- 4. Row Level Security
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles','accounts','categories','transactions','budgets','recurring_payments','savings_goals',
        'savings_contributions','debts','debt_payments','financial_plans','planned_transactions','assets',
        'net_worth_snapshots','financial_notes','asset_valuations')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','accounts','categories','transactions','budgets','recurring_payments','savings_goals',
    'savings_contributions','debts','debt_payments','financial_plans','planned_transactions','assets',
    'net_worth_snapshots','financial_notes','asset_valuations']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Ownership helpers (security invoker: they only see the caller's rows anyway)
create or replace function public.fp_owns_account(p_id uuid) returns boolean
language sql stable set search_path = public as $$
  select p_id is null or exists (select 1 from public.accounts where id = p_id and user_id = (select auth.uid()));
$$;
create or replace function public.fp_owns_category(p_id uuid) returns boolean
language sql stable set search_path = public as $$
  select p_id is null or exists (select 1 from public.categories where id = p_id and user_id = (select auth.uid()));
$$;

-- profiles: id is the auth user id
create policy fp_profiles_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy fp_profiles_insert on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy fp_profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Generic "own rows" policies + foreign-key ownership checks on write
create or replace function public.fp_create_owner_policies(p_table text, p_check text) returns void
language plpgsql as $$
begin
  execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', 'fp_' || p_table || '_select', p_table);
  execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and %s)', 'fp_' || p_table || '_insert', p_table, p_check);
  execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and %s)', 'fp_' || p_table || '_update', p_table, p_check);
  execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', 'fp_' || p_table || '_delete', p_table);
end $$;

select public.fp_create_owner_policies('accounts', 'true');
select public.fp_create_owner_policies('categories', 'true');
select public.fp_create_owner_policies('transactions',
  'public.fp_owns_account(account_id) and public.fp_owns_account(transfer_account_id) and public.fp_owns_category(category_id)
   and (recurring_payment_id is null or exists (select 1 from public.recurring_payments r where r.id = recurring_payment_id and r.user_id = (select auth.uid())))');
select public.fp_create_owner_policies('budgets', 'public.fp_owns_category(category_id)');
select public.fp_create_owner_policies('recurring_payments', 'public.fp_owns_account(account_id) and public.fp_owns_category(category_id)');
select public.fp_create_owner_policies('savings_goals', 'public.fp_owns_account(account_id)');
select public.fp_create_owner_policies('savings_contributions',
  'exists (select 1 from public.savings_goals g where g.id = goal_id and g.user_id = (select auth.uid()))
   and (transaction_id is null or exists (select 1 from public.transactions x where x.id = transaction_id and x.user_id = (select auth.uid())))');
select public.fp_create_owner_policies('debts', 'true');
select public.fp_create_owner_policies('debt_payments',
  'exists (select 1 from public.debts d where d.id = debt_id and d.user_id = (select auth.uid()))
   and public.fp_owns_account(account_id)
   and (transaction_id is null or exists (select 1 from public.transactions x where x.id = transaction_id and x.user_id = (select auth.uid())))');
select public.fp_create_owner_policies('financial_plans', 'true');
select public.fp_create_owner_policies('planned_transactions',
  '(plan_id is null or exists (select 1 from public.financial_plans p where p.id = plan_id and p.user_id = (select auth.uid())))
   and public.fp_owns_account(account_id) and public.fp_owns_category(category_id)');
select public.fp_create_owner_policies('assets', 'true');
select public.fp_create_owner_policies('asset_valuations',
  'exists (select 1 from public.assets a where a.id = asset_id and a.user_id = (select auth.uid()))');
select public.fp_create_owner_policies('net_worth_snapshots', 'true');
select public.fp_create_owner_policies('financial_notes', 'true');

drop function public.fp_create_owner_policies(text, text);

-- ---------------------------------------------------------------------
-- 5. Privileges (anon gets nothing)
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated, service_role;
revoke all on public.profiles, public.accounts, public.categories, public.transactions, public.budgets,
  public.recurring_payments, public.savings_goals, public.savings_contributions, public.debts, public.debt_payments,
  public.financial_plans, public.planned_transactions, public.assets, public.net_worth_snapshots,
  public.financial_notes, public.asset_valuations from anon;
grant select, insert, update, delete on public.profiles, public.accounts, public.categories, public.transactions,
  public.budgets, public.recurring_payments, public.savings_goals, public.savings_contributions, public.debts,
  public.debt_payments, public.financial_plans, public.planned_transactions, public.assets,
  public.net_worth_snapshots, public.financial_notes, public.asset_valuations to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. New-user bootstrap: profile + editable default categories
-- ---------------------------------------------------------------------
create or replace function public.fp_seed_default_categories(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.categories where user_id = p_user) then return; end if;
  insert into public.categories (user_id, name, type, icon, color, is_default) values
    (p_user, 'Salary', 'income', 'briefcase', '#10b981', true),
    (p_user, 'Freelance', 'income', 'laptop', '#14b8a6', true),
    (p_user, 'Investments', 'income', 'trending-up', '#06b6d4', true),
    (p_user, 'Other Income', 'income', 'plus-circle', '#22c55e', true),
    (p_user, 'Housing', 'expense', 'home', '#6366f1', true),
    (p_user, 'Groceries', 'expense', 'shopping-cart', '#f59e0b', true),
    (p_user, 'Dining', 'expense', 'utensils', '#f97316', true),
    (p_user, 'Transport', 'expense', 'car', '#3b82f6', true),
    (p_user, 'Utilities', 'expense', 'zap', '#eab308', true),
    (p_user, 'Health', 'expense', 'heart-pulse', '#ef4444', true),
    (p_user, 'Entertainment', 'expense', 'film', '#a855f7', true),
    (p_user, 'Shopping', 'expense', 'shopping-bag', '#ec4899', true),
    (p_user, 'Subscriptions', 'expense', 'repeat', '#8b5cf6', true),
    (p_user, 'Education', 'expense', 'graduation-cap', '#0ea5e9', true),
    (p_user, 'Travel', 'expense', 'plane', '#14b8a6', true),
    (p_user, 'Insurance', 'expense', 'shield', '#64748b', true),
    (p_user, 'Debt Payments', 'expense', 'landmark', '#dc2626', true),
    (p_user, 'Other', 'expense', 'circle', '#94a3b8', true);
end $$;
revoke all on function public.fp_seed_default_categories(uuid) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''))
  on conflict (id) do nothing;
  perform public.fp_seed_default_categories(new.id);
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Callable by a signed-in user whose profile predates this migration
create or replace function public.ensure_my_profile() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  insert into public.profiles (id, full_name)
  select uid, nullif(trim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), '') from auth.users u where u.id = uid
  on conflict (id) do nothing;
  perform public.fp_seed_default_categories(uid);
end $$;

-- ---------------------------------------------------------------------
-- 7. Read models (security invoker: RLS applies)
-- ---------------------------------------------------------------------

-- Balance = initial + income - expense - transfers out + transfers in
create or replace function public.account_balances(p_as_of date default null)
returns table (account_id uuid, balance numeric)
language sql stable set search_path = public as $$
  select a.id,
    a.initial_balance
    + coalesce((select sum(case t.type when 'income' then t.amount else -t.amount end)
                from public.transactions t
                where t.account_id = a.id and (p_as_of is null or t.transaction_date <= p_as_of)), 0)
    + coalesce((select sum(coalesce(t.transfer_amount, t.amount))
                from public.transactions t
                where t.type = 'transfer' and t.transfer_account_id = a.id
                  and (p_as_of is null or t.transaction_date <= p_as_of)), 0)
  from public.accounts a
  where a.user_id = (select auth.uid());
$$;

-- Income / expense per month and currency (transfers excluded by definition)
create or replace function public.cashflow_by_month(p_start date, p_end date, p_account uuid default null)
returns table (month date, currency text, income numeric, expense numeric)
language sql stable set search_path = public as $$
  select date_trunc('month', t.transaction_date)::date, a.currency,
    coalesce(sum(t.amount) filter (where t.type = 'income'), 0),
    coalesce(sum(t.amount) filter (where t.type = 'expense'), 0)
  from public.transactions t
  join public.accounts a on a.id = t.account_id
  where t.user_id = (select auth.uid())
    and t.type in ('income','expense')
    and t.transaction_date between p_start and p_end
    and (p_account is null or t.account_id = p_account)
  group by 1, 2
  order by 1;
$$;

create or replace function public.category_totals(p_start date, p_end date, p_type text default 'expense', p_account uuid default null)
returns table (category_id uuid, currency text, total numeric, tx_count bigint)
language sql stable set search_path = public as $$
  select t.category_id, a.currency, sum(t.amount), count(*)
  from public.transactions t
  join public.accounts a on a.id = t.account_id
  where t.user_id = (select auth.uid())
    and t.type = p_type
    and t.transaction_date between p_start and p_end
    and (p_account is null or t.account_id = p_account)
  group by 1, 2;
$$;

-- Month-end balance per account
create or replace function public.balance_history(p_start date, p_end date, p_account uuid default null)
returns table (month date, account_id uuid, currency text, balance numeric)
language sql stable set search_path = public as $$
  with months as (
    select d::date as month_start, (d + interval '1 month - 1 day')::date as month_end
    from generate_series(date_trunc('month', p_start), date_trunc('month', p_end), interval '1 month') d
  ),
  accts as (
    select id, currency, initial_balance from public.accounts
    where user_id = (select auth.uid()) and (p_account is null or id = p_account)
  ),
  flows as (
    select account_id as acc, transaction_date as d, case type when 'income' then amount else -amount end as delta
    from public.transactions where user_id = (select auth.uid())
    union all
    select transfer_account_id, transaction_date, coalesce(transfer_amount, amount)
    from public.transactions where user_id = (select auth.uid()) and type = 'transfer'
  )
  select m.month_start, a.id, a.currency,
    a.initial_balance + coalesce((select sum(f.delta) from flows f where f.acc = a.id and f.d <= m.month_end), 0)
  from months m cross join accts a
  order by 1;
$$;

-- Period window for a budget on a given date
create or replace function public.budget_window(p_period text, p_start date, p_end date, p_on date)
returns table (window_start date, window_end date)
language sql stable as $$
  select
    case p_period
      when 'weekly' then date_trunc('week', p_on)::date
      when 'monthly' then date_trunc('month', p_on)::date
      when 'quarterly' then date_trunc('quarter', p_on)::date
      when 'yearly' then date_trunc('year', p_on)::date
      else p_start end,
    case p_period
      when 'weekly' then (date_trunc('week', p_on) + interval '6 days')::date
      when 'monthly' then (date_trunc('month', p_on) + interval '1 month - 1 day')::date
      when 'quarterly' then (date_trunc('quarter', p_on) + interval '3 months - 1 day')::date
      when 'yearly' then (date_trunc('year', p_on) + interval '1 year - 1 day')::date
      else coalesce(p_end, p_on) end;
$$;

-- Spending per budget for the period containing p_on.
-- Budgets are in the profile's base currency; only expenses from accounts
-- in that currency count (no implicit FX conversion).
create or replace function public.budget_progress(p_on date default current_date)
returns table (budget_id uuid, window_start date, window_end date, spent numeric)
language sql stable set search_path = public as $$
  select b.id, w.window_start, w.window_end,
    coalesce((
      select sum(t.amount) from public.transactions t
      join public.accounts a on a.id = t.account_id
      where t.user_id = b.user_id and t.type = 'expense'
        and a.currency = (select p.currency from public.profiles p where p.id = b.user_id)
        and t.transaction_date between w.window_start and w.window_end
        and (b.category_id is null or t.category_id = b.category_id)
    ), 0)
  from public.budgets b
  cross join lateral public.budget_window(b.period, b.start_date, b.end_date, p_on) w
  where b.user_id = (select auth.uid());
$$;

-- Spending history for one budget over its last N periods
create or replace function public.budget_history(p_budget uuid, p_periods integer default 6)
returns table (window_start date, window_end date, spent numeric, budget_amount numeric)
language plpgsql stable set search_path = public as $$
declare b public.budgets; step interval; i integer; anchor date;
begin
  select * into b from public.budgets where id = p_budget and user_id = auth.uid();
  if not found then return; end if;
  if b.period = 'custom' then
    return query select ws.window_start, ws.window_end,
      coalesce((select sum(t.amount) from public.transactions t join public.accounts a on a.id = t.account_id
        where t.user_id = b.user_id and t.type = 'expense'
          and a.currency = (select p.currency from public.profiles p where p.id = b.user_id)
          and t.transaction_date between ws.window_start and ws.window_end
          and (b.category_id is null or t.category_id = b.category_id)), 0), b.amount
      from public.budget_window(b.period, b.start_date, b.end_date, current_date) ws;
    return;
  end if;
  step := case b.period when 'weekly' then interval '1 week' when 'monthly' then interval '1 month'
                        when 'quarterly' then interval '3 months' else interval '1 year' end;
  for i in reverse (least(greatest(p_periods, 1), 24) - 1)..0 loop
    anchor := (current_date - step * i)::date;
    return query select ws.window_start, ws.window_end,
      coalesce((select sum(t.amount) from public.transactions t join public.accounts a on a.id = t.account_id
        where t.user_id = b.user_id and t.type = 'expense'
          and a.currency = (select p.currency from public.profiles p where p.id = b.user_id)
          and t.transaction_date between ws.window_start and ws.window_end
          and (b.category_id is null or t.category_id = b.category_id)), 0), b.amount
      from public.budget_window(b.period, b.start_date, b.end_date, anchor) ws;
  end loop;
end $$;

-- Net worth in base currency (accounts in other currencies are excluded, never mixed)
create or replace function public.fp_net_worth_totals(p_user uuid)
returns table (total_assets numeric, total_liabilities numeric)
language sql stable security definer set search_path = public as $$
  with base as (select currency from public.profiles where id = p_user),
  bal as (
    select a.id,
      a.initial_balance
      + coalesce((select sum(case t.type when 'income' then t.amount else -t.amount end) from public.transactions t
                  where t.account_id = a.id and t.transaction_date <= current_date), 0)
      + coalesce((select sum(coalesce(t.transfer_amount, t.amount)) from public.transactions t
                  where t.type = 'transfer' and t.transfer_account_id = a.id and t.transaction_date <= current_date), 0) as balance
    from public.accounts a
    where a.user_id = p_user and a.is_active and a.currency = (select currency from base)
  )
  select
    coalesce((select sum(balance) from bal where balance > 0), 0)
      + coalesce((select sum(current_value) from public.assets where user_id = p_user and currency = (select currency from base)), 0),
    coalesce((select -sum(balance) from bal where balance < 0), 0)
      + coalesce((select sum(remaining_amount) from public.debts where user_id = p_user and status = 'active'), 0);
$$;
revoke all on function public.fp_net_worth_totals(uuid) from public, anon, authenticated;

create or replace function public.net_worth_now()
returns table (total_assets numeric, total_liabilities numeric)
language sql stable security definer set search_path = public as $$
  select * from public.fp_net_worth_totals(auth.uid());
$$;

-- ---------------------------------------------------------------------
-- 8. Atomic write operations
-- ---------------------------------------------------------------------

create or replace function public.capture_net_worth_snapshot() returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); tot record; sid uuid;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into tot from public.fp_net_worth_totals(uid);
  insert into public.net_worth_snapshots (user_id, snapshot_date, total_assets, total_liabilities)
  values (uid, current_date, tot.total_assets, tot.total_liabilities)
  on conflict (user_id, snapshot_date) do update
    set total_assets = excluded.total_assets, total_liabilities = excluded.total_liabilities
  returning id into sid;
  return sid;
end $$;

-- Debt repayment: payment row + (optional) expense transaction, linked, in one transaction.
create or replace function public.record_debt_payment(
  p_debt uuid, p_amount numeric, p_date date, p_account uuid default null,
  p_interest numeric default 0, p_notes text default null
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare d public.debts; tx uuid; pid uuid; cat uuid;
begin
  select * into d from public.debts where id = p_debt and user_id = auth.uid();
  if not found then raise exception 'Debt not found'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be positive'; end if;
  if p_account is not null then
    select id into cat from public.categories where user_id = auth.uid() and type = 'expense' and name = 'Debt Payments' limit 1;
    insert into public.transactions (user_id, account_id, category_id, type, amount, description, transaction_date, notes, payment_method)
    values (auth.uid(), p_account, cat, 'expense', p_amount, 'Payment: ' || d.name, coalesce(p_date, current_date), p_notes, 'bank_transfer')
    returning id into tx;
  end if;
  insert into public.debt_payments (user_id, debt_id, account_id, amount, interest_portion, payment_date, notes, transaction_id)
  values (auth.uid(), p_debt, p_account, p_amount, coalesce(p_interest, 0), coalesce(p_date, current_date), p_notes, tx)
  returning id into pid;
  return pid;
end $$;

create or replace function public.delete_debt_payment(p_payment uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare tx uuid;
begin
  delete from public.debt_payments where id = p_payment and user_id = auth.uid() returning transaction_id into tx;
  if tx is not null then delete from public.transactions where id = tx and user_id = auth.uid(); end if;
end $$;

-- Savings contribution: contribution row + (optional) transfer into the goal's account.
-- A transfer is neither income nor expense, so the money is counted exactly once.
create or replace function public.add_savings_contribution(
  p_goal uuid, p_amount numeric, p_date date, p_from_account uuid default null, p_notes text default null
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare g public.savings_goals; tx uuid; cid uuid;
begin
  select * into g from public.savings_goals where id = p_goal and user_id = auth.uid();
  if not found then raise exception 'Goal not found'; end if;
  if p_amount is null or p_amount = 0 then raise exception 'Amount must not be zero'; end if;
  if p_from_account is not null and g.account_id is not null and p_from_account <> g.account_id then
    insert into public.transactions (user_id, account_id, transfer_account_id, type, amount, description, transaction_date, notes)
    values (auth.uid(),
      case when p_amount > 0 then p_from_account else g.account_id end,
      case when p_amount > 0 then g.account_id else p_from_account end,
      'transfer', abs(p_amount), 'Savings: ' || g.name, coalesce(p_date, current_date), p_notes)
    returning id into tx;
  end if;
  insert into public.savings_contributions (user_id, goal_id, amount, contribution_date, notes, transaction_id)
  values (auth.uid(), p_goal, p_amount, coalesce(p_date, current_date), p_notes, tx)
  returning id into cid;
  return cid;
end $$;

create or replace function public.delete_savings_contribution(p_contribution uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare tx uuid;
begin
  delete from public.savings_contributions where id = p_contribution and user_id = auth.uid() returning transaction_id into tx;
  if tx is not null then delete from public.transactions where id = tx and user_id = auth.uid(); end if;
end $$;

-- Asset valuation at a specific date; keeps current_value = latest valuation
create or replace function public.record_asset_value(p_asset uuid, p_value numeric, p_date date default current_date) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.assets where id = p_asset and user_id = auth.uid()) then raise exception 'Asset not found'; end if;
  if p_value is null or p_value < 0 then raise exception 'Value must be zero or positive'; end if;
  insert into public.asset_valuations (user_id, asset_id, value, valued_on)
  values (auth.uid(), p_asset, p_value, coalesce(p_date, current_date))
  on conflict (asset_id, valued_on) do update set value = excluded.value;
  update public.assets a set current_value = v.value
  from (select value from public.asset_valuations where asset_id = p_asset order by valued_on desc limit 1) v
  where a.id = p_asset and a.current_value is distinct from v.value;
end $$;

-- Category deletion: detach references, then delete (atomic)
create or replace function public.delete_category(p_category uuid) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.categories where id = p_category and user_id = auth.uid()) then raise exception 'Category not found'; end if;
  update public.transactions set category_id = null where category_id = p_category and user_id = auth.uid();
  update public.recurring_payments set category_id = null where category_id = p_category and user_id = auth.uid();
  update public.planned_transactions set category_id = null where category_id = p_category and user_id = auth.uid();
  delete from public.budgets where category_id = p_category and user_id = auth.uid();
  delete from public.categories where id = p_category and user_id = auth.uid();
end $$;

-- CSV import: all rows or none. RLS validates ownership of every row.
create or replace function public.import_transactions(p_rows jsonb) returns integer
language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'No rows to import'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Import at most 5000 rows at a time'; end if;
  insert into public.transactions (user_id, account_id, category_id, type, amount, description, transaction_date, merchant, payment_method, notes)
  select auth.uid(), r.account_id, r.category_id, r.type, r.amount, r.description, r.transaction_date, r.merchant, r.payment_method, r.notes
  from jsonb_to_recordset(p_rows) as r(account_id uuid, category_id uuid, type text, amount numeric, description text,
    transaction_date date, merchant text, payment_method text, notes text);
  get diagnostics n = row_count;
  return n;
end $$;

-- Parent deletions with children, atomically. Money that actually moved
-- (linked transfer / expense transactions) is kept in the ledger.
create or replace function public.delete_savings_goal(p_goal uuid) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.savings_goals where id = p_goal and user_id = auth.uid()) then raise exception 'Goal not found'; end if;
  delete from public.savings_contributions where goal_id = p_goal and user_id = auth.uid();
  delete from public.savings_goals where id = p_goal and user_id = auth.uid();
end $$;

create or replace function public.delete_debt(p_debt uuid) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.debts where id = p_debt and user_id = auth.uid()) then raise exception 'Debt not found'; end if;
  delete from public.debt_payments where debt_id = p_debt and user_id = auth.uid();
  delete from public.debts where id = p_debt and user_id = auth.uid();
end $$;

create or replace function public.delete_financial_plan(p_plan uuid) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.financial_plans where id = p_plan and user_id = auth.uid()) then raise exception 'Plan not found'; end if;
  delete from public.planned_transactions where plan_id = p_plan and user_id = auth.uid();
  delete from public.financial_plans where id = p_plan and user_id = auth.uid();
end $$;

-- Recurring generation ------------------------------------------------
create or replace function public.next_occurrence(p_date date, p_freq text, p_anchor date) returns date
language plpgsql immutable as $$
declare k integer; months integer; candidate date;
begin
  if p_freq = 'weekly' then return p_date + 7; end if;
  if p_freq = 'biweekly' then return p_date + 14; end if;
  months := case p_freq when 'monthly' then 1 when 'quarterly' then 3 when 'yearly' then 12 else 1 end;
  k := greatest(((extract(year from p_date)::int - extract(year from p_anchor)::int) * 12
        + extract(month from p_date)::int - extract(month from p_anchor)::int) / months - 1, 0);
  loop
    candidate := (p_anchor + make_interval(months => k * months))::date;
    exit when candidate > p_date;
    k := k + 1;
  end loop;
  return candidate;
end $$;

-- Idempotent: the unique (recurring_payment_id, transaction_date) index
-- guarantees a due date never produces two transactions, even when the
-- job runs concurrently or twice.
create or replace function public.fp_generate_due_recurring(p_user uuid, p_until date) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; d date; n integer := 0; inserted integer;
begin
  for r in
    select * from public.recurring_payments
    where user_id = p_user and is_active and auto_create_transaction
      and next_due_date is not null and next_due_date <= p_until
    for update skip locked
  loop
    d := r.next_due_date;
    while d <= p_until and (r.end_date is null or d <= r.end_date) loop
      insert into public.transactions (user_id, account_id, category_id, type, amount, description, transaction_date, is_recurring, recurring_payment_id)
      values (r.user_id, r.account_id, r.category_id, r.type, r.amount, r.name, d, true, r.id)
      on conflict (recurring_payment_id, transaction_date) where recurring_payment_id is not null do nothing;
      get diagnostics inserted = row_count;
      n := n + inserted;
      d := public.next_occurrence(d, r.frequency, r.start_date);
    end loop;
    update public.recurring_payments
      set next_due_date = d, is_active = (r.end_date is null or d <= r.end_date)
      where id = r.id;
  end loop;
  return n;
end $$;
revoke all on function public.fp_generate_due_recurring(uuid, date) from public, anon, authenticated;

create or replace function public.generate_my_recurring(p_until date default current_date) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  return public.fp_generate_due_recurring(auth.uid(), least(p_until, current_date));
end $$;

-- Scheduled job entry point (service_role / pg_cron only)
create or replace function public.generate_all_recurring() returns integer
language plpgsql security definer set search_path = public as $$
declare u uuid; n integer := 0;
begin
  for u in select distinct user_id from public.recurring_payments where is_active and auto_create_transaction and next_due_date <= current_date loop
    n := n + public.fp_generate_due_recurring(u, current_date);
  end loop;
  for u in select id from public.profiles loop
    insert into public.net_worth_snapshots (user_id, snapshot_date, total_assets, total_liabilities)
    select u, current_date, t.total_assets, t.total_liabilities from public.fp_net_worth_totals(u) t
    on conflict (user_id, snapshot_date) do update
      set total_assets = excluded.total_assets, total_liabilities = excluded.total_liabilities;
  end loop;
  return n;
end $$;
revoke all on function public.generate_all_recurring() from public, anon, authenticated;
grant execute on function public.generate_all_recurring() to service_role;

-- Delete all of the caller's data (used by the account deletion workflow)
create or replace function public.delete_my_data() returns void
language plpgsql security invoker set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  delete from public.savings_contributions where user_id = uid;
  delete from public.debt_payments where user_id = uid;
  delete from public.planned_transactions where user_id = uid;
  delete from public.financial_plans where user_id = uid;
  delete from public.transactions where user_id = uid;
  delete from public.recurring_payments where user_id = uid;
  delete from public.budgets where user_id = uid;
  delete from public.savings_goals where user_id = uid;
  delete from public.debts where user_id = uid;
  delete from public.asset_valuations where user_id = uid;
  delete from public.assets where user_id = uid;
  delete from public.net_worth_snapshots where user_id = uid;
  delete from public.financial_notes where user_id = uid;
  delete from public.categories where user_id = uid;
  delete from public.accounts where user_id = uid;
end $$;

-- Function privileges: signed-in users only
do $$
declare f text;
begin
  foreach f in array array[
    'public.ensure_my_profile()',
    'public.account_balances(date)',
    'public.cashflow_by_month(date, date, uuid)',
    'public.category_totals(date, date, text, uuid)',
    'public.balance_history(date, date, uuid)',
    'public.budget_window(text, date, date, date)',
    'public.budget_progress(date)',
    'public.budget_history(uuid, integer)',
    'public.net_worth_now()',
    'public.capture_net_worth_snapshot()',
    'public.record_debt_payment(uuid, numeric, date, uuid, numeric, text)',
    'public.delete_debt_payment(uuid)',
    'public.add_savings_contribution(uuid, numeric, date, uuid, text)',
    'public.delete_savings_contribution(uuid)',
    'public.record_asset_value(uuid, numeric, date)',
    'public.delete_category(uuid)',
    'public.delete_savings_goal(uuid)',
    'public.delete_debt(uuid)',
    'public.delete_financial_plan(uuid)',
    'public.import_transactions(jsonb)',
    'public.next_occurrence(date, text, date)',
    'public.generate_my_recurring(date)',
    'public.delete_my_data()',
    'public.fp_owns_account(uuid)',
    'public.fp_owns_category(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Avatars: public-read bucket, each user may only write inside <uid>/
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists fp_avatars_insert on storage.objects;
drop policy if exists fp_avatars_update on storage.objects;
drop policy if exists fp_avatars_delete on storage.objects;
drop policy if exists fp_avatars_select on storage.objects;
create policy fp_avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fp_avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fp_avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fp_avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;

-- ---------------------------------------------------------------------
-- 9. Daily scheduled job (pg_cron). Outside the transaction so a project
--    without pg_cron still gets everything above. The app also exposes
--    /api/cron/recurring (protected by CRON_SECRET) as an alternative.
-- ---------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'finance-planner-daily';
  perform cron.schedule('finance-planner-daily', '10 0 * * *', 'select public.generate_all_recurring()');
exception when others then
  raise notice 'pg_cron not available (%). Use /api/cron/recurring instead.', sqlerrm;
end $$;

notify pgrst, 'reload schema';
