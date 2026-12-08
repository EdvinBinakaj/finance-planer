import { NavLink, Outlet } from "react-router";
import { Database, Palette, Shield, SlidersHorizontal, Tags, User } from "lucide-react";
import { PageHeader } from "~/components/ui/page-header";
import { cn } from "~/components/ui/cn";

const TABS = [
  { to: "/settings", label: "Profile", icon: User, end: true },
  { to: "/settings/preferences", label: "Preferences", icon: SlidersHorizontal },
  { to: "/settings/appearance", label: "Appearance", icon: Palette },
  { to: "/settings/categories", label: "Categories", icon: Tags },
  { to: "/settings/security", label: "Security", icon: Shield },
  { to: "/settings/data", label: "Data & account", icon: Database },
];

export default function SettingsLayout() {
  return (
    <>
      <PageHeader title="Settings" description="Manage your profile, preferences, appearance and data." />
      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <nav aria-label="Settings" className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:mx-0 lg:flex-col lg:overflow-visible">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              preventScrollReset
              className={({ isActive }) =>
                cn(
                  "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors",
                  isActive ? "bg-card text-foreground shadow-[0_0_0_1px_var(--border)]" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )
              }
            >
              <t.icon className="size-4" aria-hidden />
              {t.label}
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
