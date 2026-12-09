import { useState, useEffect } from "react";
import { Link, NavLink, useFetcher } from "react-router";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { NAV_SECTIONS } from "./nav";
import { Brand } from "../brand";
import { cn } from "../ui/cn";
import { Tooltip } from "../ui/tooltip";
import { useT } from "~/hooks/use-i18n";

function NavList({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const t = useT();
  return (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-2" aria-label={t("nav.main")}>
      {NAV_SECTIONS.map((section, i) => (
        <div key={i} className={cn(i === NAV_SECTIONS.length - 1 && "mt-auto")}>
          {section.label && !collapsed && (
            <p className="mb-1.5 px-2.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">{t(`nav.${section.label}`)}</p>
          )}
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const link = (
                <NavLink
                  to={item.to}
                  end={item.end}
                  prefetch="intent"
                  onClick={onNavigate}
                  aria-label={collapsed ? t(`nav.${item.label}`) : undefined}
                  className={({ isActive }) =>
                    cn(
                      "group flex items-center gap-2.5 rounded-lg text-[13px] font-medium transition-colors",
                      collapsed ? "size-9 justify-center" : "h-8 px-2.5",
                      isActive
                        ? "bg-card text-foreground shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/0.04)]"
                        : "text-sidebar-foreground hover:bg-[color-mix(in_srgb,var(--sidebar-foreground)_7%,transparent)] hover:text-foreground",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon className={cn("size-4 shrink-0", isActive ? "text-primary" : "opacity-70 group-hover:opacity-100")} aria-hidden />
                      {!collapsed && <span className="truncate">{t(`nav.${item.label}`)}</span>}
                    </>
                  )}
                </NavLink>
              );
              return (
                <li key={item.to}>
                  {collapsed ? (
                    <Tooltip content={t(`nav.${item.label}`)} side="right">
                      {link}
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({ collapsed: savedCollapsed, mobileOpen, onMobileClose }: { collapsed: boolean; mobileOpen: boolean; onMobileClose: () => void }) {
  const fetcher = useFetcher();
  const t = useT();
  // Optimistic: reflect the toggle immediately, persist in the background.
  const pending = fetcher.formData?.get("sidebarCollapsed");
  const collapsed = pending != null ? pending === "true" : savedCollapsed;

  const toggle = () =>
    fetcher.submit({ intent: "sidebar", sidebarCollapsed: String(!collapsed) }, { method: "post", action: "/api/preferences" });

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <>
      {/* Desktop */}
      <aside
        className={cn(
          "no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 lg:flex",
          collapsed ? "w-[64px]" : "w-[248px]",
        )}
      >
        <div className={cn("flex h-14 items-center", collapsed ? "justify-center" : "justify-between px-4")}>
          <Link to="/" aria-label={t("nav.dashboard")}>
            <Brand collapsed={collapsed} />
          </Link>
          {!collapsed && (
            <button type="button" onClick={toggle} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t("nav.collapse")}>
              <PanelLeftClose className="size-4" />
            </button>
          )}
        </div>
        <NavList collapsed={collapsed} />
        {collapsed && (
          <div className="flex justify-center pb-4">
            <button type="button" onClick={toggle} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t("nav.expand")}>
              <PanelLeftOpen className="size-4" />
            </button>
          </div>
        )}
        {!collapsed && <div className="h-3" />}
      </aside>

      {/* Mobile drawer */}
      {mounted && mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={t("nav.navigation")}>
          <div className="absolute inset-0 animate-fade-in bg-black/40" onClick={onMobileClose} aria-hidden />
          <aside className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] animate-slide-in-left flex-col border-r border-border bg-sidebar shadow-2xl">
            <div className="flex h-14 items-center justify-between px-4">
              <Brand />
              <button type="button" onClick={onMobileClose} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" aria-label={t("nav.closeNavigation")}>
                <X className="size-4" />
              </button>
            </div>
            <NavList collapsed={false} onNavigate={onMobileClose} />
            <div className="h-4" />
          </aside>
        </div>
      )}
    </>
  );
}
