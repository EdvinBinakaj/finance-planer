import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  // Auth (public)
  route("auth/callback", "routes/auth/callback.tsx"),
  route("logout", "routes/auth/logout.tsx"),
  route("verify-email", "routes/auth/verify-email.tsx"),
  route("reset-password", "routes/auth/reset-password.tsx"),
  layout("routes/auth/layout.tsx", [
    route("login", "routes/auth/login.tsx"),
    route("register", "routes/auth/register.tsx"),
    route("forgot-password", "routes/auth/forgot-password.tsx"),
  ]),

  // UI language before sign-in (cookie)
  route("api/language", "routes/api/language.ts"),

  // Scheduled job endpoint (secret-protected)
  route("api/cron/recurring", "routes/api/cron-recurring.ts"),

  // Application (protected)
  layout("routes/app/layout.tsx", [
    index("routes/app/dashboard.tsx"),
    route("transactions", "routes/app/transactions.tsx"),
    route("transactions/export.csv", "routes/app/transactions-export.ts"),
    route("accounts", "routes/app/accounts.tsx"),
    route("accounts/:accountId", "routes/app/account-detail.tsx"),
    route("budgets", "routes/app/budgets.tsx"),
    route("recurring", "routes/app/recurring.tsx"),
    route("savings", "routes/app/savings.tsx"),
    route("debts", "routes/app/debts.tsx"),
    route("planning", "routes/app/planning.tsx"),
    route("planning/:planId", "routes/app/plan-detail.tsx"),
    route("assets", "routes/app/assets.tsx"),
    route("net-worth", "routes/app/net-worth.tsx"),
    route("reports", "routes/app/reports.tsx"),
    route("reports/export.csv", "routes/app/reports-export.ts"),
    route("notes", "routes/app/notes.tsx"),
    route("search", "routes/app/search.tsx"),
    route("api/preferences", "routes/app/api-preferences.ts"),
    route("settings", "routes/app/settings/layout.tsx", [
      index("routes/app/settings/profile.tsx"),
      route("preferences", "routes/app/settings/preferences.tsx"),
      route("appearance", "routes/app/settings/appearance.tsx"),
      route("categories", "routes/app/settings/categories.tsx"),
      route("security", "routes/app/settings/security.tsx"),
      route("data", "routes/app/settings/data.tsx"),
    ]),
    route("settings/export.json", "routes/app/settings/export.ts"),
  ]),

  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
