import { NavLink, Outlet } from "react-router";
import { Database, Palette, Shield, SlidersHorizontal, Tags, User } from "lucide-react";
import { PageHeader } from "~/components/ui/page-header";
import { cn } from "~/components/ui/cn";
import { useT } from "~/hooks/use-i18n";

const TABS = [
  { to: "/settings", label: "profile" as const, icon: User, end: true },
  { to: "/settings/preferences", label: "preferences" as const, icon: SlidersHorizontal },
  { to: "/settings/appearance", label: "appearance" as const, icon: Palette },
  { to: "/settings/categories", label: "categories" as const, icon: Tags },
  { to: "/settings/security", label: "security" as const, icon: Shield },
  { to: "/settings/data", label: "data" as const, icon: Database },
];

export default function SettingsLayout() {
  const t = useT();
  return (
    <>
      <PageHeader title={t("nav.settings")} description={t("settings.description")} />
      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <nav aria-label={t("nav.settings")} className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:mx-0 lg:flex-col lg:overflow-visible">
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              preventScrollReset
              className={({ isActive }) =>
                cn(
                  "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors",
                  isActive ? "bg-card text-foreground shadow-[0_0_0_1px_var(--border)]" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )
              }
            >
              <tab.icon className="size-4" aria-hidden />
              {t(`settings.tabs.${tab.label}`)}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          <Outlet />
        </div>
      </div>
    </>
  );
}
