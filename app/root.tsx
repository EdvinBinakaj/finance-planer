import { useEffect, useMemo } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from "react-router";

import type { Route } from "./+types/root";
import { supabaseMiddleware } from "./lib/auth.server";
import { getPublicEnv } from "./lib/env.server";
import { applyAppearance, DEFAULT_APPEARANCE, themeBootScript, themeStyleSheet, type Appearance } from "./lib/theme";
import { ToastProvider } from "./components/ui/toast";
import { getI18n, negotiateLang, normalizeLang, readLangCookie } from "./lib/i18n";
import { pageTitle } from "./lib/meta";
import { buttonClass } from "./components/ui/button";
import "./app.css";

export const middleware: Route.MiddlewareFunction[] = [supabaseMiddleware];

export function loader({ request }: Route.LoaderArgs) {
  // Language before sign-in: saved choice (cookie), else the browser's preference.
  // Signed-in users use their profile language (see routes/app/layout).
  const lang = readLangCookie(request.headers.get("Cookie")) ?? negotiateLang(request.headers.get("Accept-Language"));
  // Fails fast with a readable message if the environment is misconfigured.
  return { ENV: getPublicEnv(), lang };
}

export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&display=swap",
  },
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
];

export const meta: Route.MetaFunction = ({ matches }) => [
  ...pageTitle(matches, "meta.appTitle"),
  { name: "description", content: "Plan, track and grow your personal finances." },
];

function useAppearance(): Appearance {
  const appData = useRouteLoaderData("routes/app/layout") as { preferences?: { appearance?: Appearance } } | undefined;
  return appData?.preferences?.appearance ?? DEFAULT_APPEARANCE;
}

/** Profile language when signed in, else the root loader's language. */
function useUiLang() {
  const root = useRouteLoaderData("root") as { lang?: string } | undefined;
  const app = useRouteLoaderData("routes/app/layout") as { profile?: { locale?: string } } | undefined;
  return normalizeLang(app?.profile?.locale ?? root?.lang);
}

export function Layout({ children }: { children: React.ReactNode }) {
  const appearance = useAppearance();
  const lang = useUiLang();
  const i18n = useMemo(() => getI18n(lang), [lang]);

  useEffect(() => {
    applyAppearance(appearance);
    if (appearance.theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyAppearance(appearance);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [appearance]);

  return (
    <html
      lang={lang}
      suppressHydrationWarning
      data-density={appearance.density}
      data-reduced-motion={String(appearance.reducedMotion)}
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <script dangerouslySetInnerHTML={{ __html: themeBootScript(appearance.theme) }} />
        <style id="theme-vars" dangerouslySetInnerHTML={{ __html: themeStyleSheet(appearance) }} />
        <Meta />
        <Links />
      </head>
      <body className="min-h-dvh">
        <I18nextProvider i18n={i18n}>
          <ToastProvider>{children}</ToastProvider>
        </I18nextProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const { t } = useTranslation();
  let status = 500;
  let message: string = t("errors.boundaryTitle");
  let details: string = t("errors.boundaryText");
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    message = error.status === 404 ? t("errors.notFoundTitle") : t("errors.requestFailed");
    details =
      error.status === 404
        ? t("errors.notFoundText")
        : typeof error.data === "string"
          ? String(t(error.data as never, { defaultValue: error.data } as never))
          : error.statusText || details;
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md text-center">
        <p className="text-sm font-semibold text-primary">{status}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{message}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{details}</p>
        <div className="mt-6 flex justify-center gap-2">
          <Link to="/" className={buttonClass("primary")}>
            {t("errors.goToDashboard")}
          </Link>
          <button type="button" onClick={() => window.location.reload()} className={buttonClass("outline")}>
            {t("common.reload")}
          </button>
        </div>
        {stack && <pre className="mt-6 max-h-64 overflow-auto rounded-lg bg-muted p-4 text-left text-xs">{stack}</pre>}
      </div>
    </main>
  );
}
