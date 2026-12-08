# Ledgerly — Finance Planner

A multi-user personal finance planner built with React Router (framework mode), TypeScript, Tailwind CSS v4 and Supabase (Postgres, Auth, Storage).

Features: accounts with computed balances, transactions (filters, bulk actions, CSV import/export, transfers), budgets with alerts and history, recurring payments with scheduled generation, savings goals, debts & loans, financial planning (planned vs. actual, forecasts), assets, net worth snapshots, reports (CSV / print), financial notes, global search, and full settings (profile & avatar, regional preferences, appearance with live preview, categories, security, data export, account deletion).

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env` from the example and fill in your Supabase project values (Project Settings → API Keys):

   ```bash
   cp .env.example .env
   ```

   | Variable | Where it is used |
   | --- | --- |
   | `SUPABASE_URL` | Server and browser |
   | `SUPABASE_PUBLISHABLE_KEY` | Server and browser; all normal requests run as the signed-in user under RLS |
   | `SUPABASE_SECRET_KEY` | **Server only** — account deletion and the scheduled recurring job. Never sent to the browser |
   | `CRON_SECRET` | Optional — enables `POST /api/cron/recurring` |

   The app validates these at startup and refuses to run with missing or placeholder values. `.env` is gitignored.

3. Apply the database migration. Open the Supabase **SQL Editor**, paste the whole of
   `supabase/migrations/20261207000001_finance_planner_foundation.sql` and run it (or use `supabase db push` with the Supabase CLI).
   The migration is idempotent and safe to re-run. It keeps the existing tables and data and adds:
   - missing columns, foreign keys, CHECK constraints and indexes
   - Row Level Security policies on every table (owner-only, with ownership checks on referenced accounts and categories)
   - triggers that keep goal totals, debt balances and timestamps consistent
   - RPC functions for atomic operations (debt payments, savings contributions, CSV import, deletes, summaries)
   - a signup trigger that creates the profile and default categories
   - the `avatars` storage bucket and its policies
   - a daily `pg_cron` job for recurring payments and net-worth snapshots (skipped with a notice if `pg_cron` is not enabled)

4. Configure Supabase Auth (Authentication → URL Configuration):
   - **Site URL**: your app URL (for local development `http://localhost:5173`)
   - **Redirect URLs**: add `http://localhost:5173/auth/callback` and your production `https://<your-domain>/auth/callback`

   Email confirmation, password reset and email-change links all land on `/auth/callback`.

5. Start the dev server:

   ```bash
   npm run dev
   ```

## Scheduled recurring payments

Recurring payments generate their transactions idempotently (a unique index on `(recurring_payment_id, transaction_date)` stops duplicates). Generation runs:

- daily for everyone, through the `finance-planner-daily` pg_cron job the migration creates (the migration enables `pg_cron` itself; if your project doesn't allow that, it skips the job with a notice), and
- on demand, for the signed-in user only, with **Book due payments** on the Recurring payments page.

If you can't use pg_cron, set `CRON_SECRET` and call the endpoint from any scheduler:

```bash
curl -X POST https://<your-domain>/api/cron/recurring -H "Authorization: Bearer $CRON_SECRET"
```

## Security model

- Browser and server use separate Supabase clients. Sessions live in HTTP-only-capable cookies managed by `@supabase/ssr`, and every request is authenticated on the server with `auth.getUser()`.
- `user_id` is never taken from the browser. It defaults to `auth.uid()` in the database, and RLS enforces ownership on every row.
- The secret key is only read in `*.server.ts` modules, which the build never includes in client code.
- Money is handled with decimal arithmetic. Totals only combine amounts in the profile's base currency; other currencies are shown separately.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Development server with HMR |
| `npm run typecheck` | Generate route types and run TypeScript |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
