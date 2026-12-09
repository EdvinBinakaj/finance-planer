import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate, useNavigation, useRouteLoaderData, useSearchParams } from "react-router";
import type { Route } from "./+types/layout";
import { getResponseHeaders, getSupabase, getUser, requireUserMiddleware } from "~/lib/auth.server";
import { langCookie, normalizeLang, readLangCookie } from "~/lib/i18n";
import { useMsg, useT } from "~/hooks/use-i18n";
import { getAccountsWithBalances, getCategories, getProfile, loaderError } from "~/lib/finance.server";
import { addDays, today, todayIn } from "~/lib/dates";
import { dec, percent, toMoneyString } from "~/lib/money";
import { Sidebar } from "~/components/layout/sidebar";
import { Header } from "~/components/layout/header";
import { useToast } from "~/components/ui/toast";
import { PageSkeleton } from "~/components/ui/skeleton";
import { getBrowserSupabaseClient } from "~/lib/supabase.client";
import type { PublicEnv } from "~/lib/public-env";

export const middleware: Route.MiddlewareFunction[] = [requireUserMiddleware];

/** title/detail are translation keys; `amount` is formatted as money in the browser. */
export type AppNotification = {
  id: string;
  kind: "bill" | "budget" | "goal" | "debt";
  tone: "warning" | "danger" | "info";
  title: string;
  detail?: string;
  params: Record<string, string | number>;
  amount?: string;
  href: string;
  date?: string;
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const now = today();

  const [{ profile, preferences }, accounts, categories, recurring, budgets, progress, goals, debts] = await Promise.all([
    getProfile(supabase, user.id),
    getAccountsWithBalances(supabase),
    getCategories(supabase),
    supabase
      .from("recurring_payments")
      .select("id,name,amount,type,next_due_date,reminder_days,account_id")
      .eq("is_active", true)
      .not("next_due_date", "is", null)
      .lte("next_due_date", addDays(now, 60))
      .order("next_due_date"),
    supabase.from("budgets").select("id,name,amount,alert_percentage"),
    supabase.rpc("budget_progress", { p_on: now }),
    supabase.from("savings_goals").select("id,name,target_amount,current_amount,target_date").eq("status", "active").not("target_date", "is", null),
    supabase.from("debts").select("id,name,minimum_payment,due_date").eq("status", "active").not("due_date", "is", null),
  ]);
  for (const r of [recurring, budgets, progress, goals, debts]) if (r.error) loaderError(r.error, "notifications");

  const localToday = todayIn(profile.timezone);
  const notifications: AppNotification[] = [];
  for (const r of recurring.data ?? []) {
    if (!r.next_due_date) continue;
    if (r.next_due_date <= addDays(localToday, r.reminder_days)) {
      const overdue = r.next_due_date < localToday;
      notifications.push({
        id: `bill-${r.id}`,
        kind: "bill",
        tone: overdue ? "danger" : "warning",
        title: r.type === "income" ? "notifications.incomeExpected" : "notifications.billDue",
        params: { name: r.name },
        amount: toMoneyString(r.amount),
        href: "/recurring",
        date: r.next_due_date,
      });
    }
  }
  const spentById = new Map((progress.data ?? []).map((p) => [p.budget_id, p.spent]));
  for (const b of budgets.data ?? []) {
    const pct = percent(spentById.get(b.id) ?? 0, b.amount);
    if (pct >= b.alert_percentage) {
      notifications.push({
        id: `budget-${b.id}`,
        kind: "budget",
        tone: pct >= 100 ? "danger" : "warning",
        title: pct >= 100 ? "notifications.budgetExceeded" : "notifications.budgetAt",
        detail: "notifications.used",
        params: { name: b.name, pct: Math.round(pct) },
        href: "/budgets",
      });
    }
  }
  for (const g of goals.data ?? []) {
    if (g.target_date && g.target_date <= addDays(localToday, 30) && dec(g.current_amount).lt(g.target_amount)) {
      notifications.push({
        id: `goal-${g.id}`,
        kind: "goal",
        tone: g.target_date < localToday ? "danger" : "info",
        title: g.target_date < localToday ? "notifications.goalPassed" : "notifications.goalApproaching",
        detail: "notifications.funded",
        params: { name: g.name, pct: Math.round(percent(g.current_amount, g.target_amount)) },
        href: "/savings",
        date: g.target_date,
      });
    }
  }
  for (const d of debts.data ?? []) {
    if (d.due_date && d.due_date <= addDays(localToday, 7)) {
      notifications.push({
        id: `debt-${d.id}`,
        kind: "debt",
        tone: d.due_date < localToday ? "danger" : "warning",
        title: "notifications.debtDue",
        detail: "notifications.minimum",
        params: { name: d.name },
        amount: toMoneyString(d.minimum_payment),
        href: "/debts",
        date: d.due_date,
      });
    }
  }

  // Keep the language cookie in step with the profile so pages before sign-in match.
  const lang = normalizeLang(profile.locale);
  if (readLangCookie(request.headers.get("Cookie")) !== lang) {
    getResponseHeaders(context).append("Set-Cookie", langCookie(lang, process.env.NODE_ENV === "production"));
  }

  return {
    user: { id: user.id, email: user.email ?? "" },
    profile,
    preferences,
    accounts,
    categories,
    notifications,
    today: localToday,
  };
}

/** Sign out in this tab when the session ends in another tab. */
function useAuthSync() {
  const root = useRouteLoaderData("root") as { ENV: PublicEnv } | undefined;
  const navigate = useNavigate();
  useEffect(() => {
    if (!root?.ENV) return;
    const client = getBrowserSupabaseClient(root.ENV);
    const { data } = client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") navigate("/login", { replace: true });
    });
    return () => data.subscription.unsubscribe();
  }, [root?.ENV, navigate]);
}

function useNoticeToast() {
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const t = useT();
  const notice = params.get("notice");
  useEffect(() => {
    if (!notice) return;
    if (notice === "password-updated") toast.success(t("auth.passwordUpdatedToast"));
    const next = new URLSearchParams(params);
    next.delete("notice");
    setParams(next, { replace: true, preventScrollReset: true });
  }, [notice, params, setParams, toast, t]);
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigation = useNavigation();
  const t = useT();
  useAuthSync();
  useNoticeToast();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  // Skeleton only for real page changes (not for searches/filters on the same page).
  const changingPage = navigation.state === "loading" && navigation.location && navigation.location.pathname !== location.pathname;

  return (
    <div className="flex min-h-dvh bg-background">
      <Sidebar collapsed={loaderData.preferences.appearance.sidebarCollapsed} mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenMobileNav={() => setMobileOpen(true)} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div key={location.pathname} className="animate-fade-in">
            {changingPage ? <PageSkeleton /> : <Outlet />}
          </div>
        </main>
      </div>
      {navigation.state !== "idle" && (
        <div className="no-print fixed inset-x-0 top-0 z-[70] h-0.5 overflow-hidden" role="progressbar" aria-label={t("common.loading")}>
          <div className="h-full w-1/3 animate-[shimmer_1s_linear_infinite] bg-primary" style={{ animationName: "fp-progress" }} />
        </div>
      )}
      <style>{`@keyframes fp-progress{from{transform:translateX(-100%)}to{transform:translateX(300%)}}`}</style>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const t = useT();
  const msg = useMsg();
  const message =
    error && typeof error === "object" && "data" in error && typeof (error as { data: unknown }).data === "string"
      ? msg((error as { data: string }).data)
      : t("errors.workspace");
  return (
    <div className="flex min-h-dvh items-center justify-center p-6 text-center">
      <div>
        <h1 className="text-lg font-semibold">{t("errors.boundaryTitle")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        <button type="button" className="mt-4 text-sm font-medium text-primary" onClick={() => window.location.reload()}>
          {t("common.reload")}
        </button>
      </div>
    </div>
  );
}
