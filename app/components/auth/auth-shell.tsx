import type { ReactNode } from "react";
import { Link } from "react-router";
import { Brand } from "../brand";
import { Trans, useTranslation } from "react-i18next";
import { LanguageSwitcher } from "../language-switcher";

export function AuthShell({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
      <aside className="relative hidden overflow-hidden border-r border-border bg-sidebar lg:flex lg:flex-col lg:justify-between lg:p-10">
        <Link to="/" aria-label={t("auth.homeLink")}>
          <Brand />
        </Link>
        <div className="max-w-md">
          <p className="text-3xl font-semibold leading-tight tracking-tight text-foreground">
            <Trans i18nKey="auth.heroTitle" components={{ em: <span className="text-primary" /> }} />
          </p>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {t("auth.heroText")}
          </p>
          <ul className="mt-8 grid gap-3 text-sm text-foreground/80">
            {[t("auth.heroPoint1"), t("auth.heroPoint2"), t("auth.heroPoint3")].map((point) => (
              <li key={point} className="flex items-center gap-2.5">
                <span className="size-1.5 rounded-full bg-primary" />
                {point}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} Ledgerly</p>
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -top-40 size-[480px] rounded-full opacity-[0.12] blur-3xl"
          style={{ background: "radial-gradient(circle, var(--primary), transparent 65%)" }}
        />
      </aside>
      <main className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[400px] animate-slide-up">
          <div className="mb-8 flex items-center justify-between">
            <span className="lg:invisible">
              <Brand />
            </span>
            <LanguageSwitcher />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-center text-sm text-muted-foreground">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

export function FormAlert({ tone = "danger", children }: { tone?: "danger" | "success" | "info"; children: ReactNode }) {
  const cls = {
    danger: "border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] text-danger",
    success: "border-[color-mix(in_srgb,var(--success)_30%,transparent)] bg-[color-mix(in_srgb,var(--success)_8%,transparent)] text-success",
    info: "border-border bg-muted text-foreground",
  }[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`mb-5 rounded-lg border px-3.5 py-2.5 text-[13px] ${cls}`}>
      {children}
    </div>
  );
}
