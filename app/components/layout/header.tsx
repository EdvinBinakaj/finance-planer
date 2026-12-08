import { useState } from "react";
import { Form, useFetcher, useLocation, useNavigate, useSearchParams } from "react-router";
import { Bell, CalendarDays, LogOut, Menu, Monitor, Moon, Palette, Plus, Search, Settings, Sun, User } from "lucide-react";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { applyAppearance, type Appearance } from "~/lib/theme";
import { parseISODate, relativeDays } from "~/lib/dates";
import { Button } from "../ui/button";
import { Dropdown, DropdownItem, DropdownSeparator } from "../ui/dropdown";
import { TransactionDialog } from "../forms/transaction-form";
import { cn } from "../ui/cn";

function initials(name: string | null, email: string) {
  const src = (name || email).trim();
  const parts = src.split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "U";
}

export function Avatar({ name, email, url, size = 32 }: { name: string | null; email: string; url?: string | null; size?: number }) {
  return url ? (
    <img src={url} alt="" className="rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      className="flex items-center justify-center rounded-full bg-accent text-[12px] font-semibold text-accent-foreground"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {initials(name, email)}
    </span>
  );
}

function ThemeToggle() {
  const { preferences } = useAppData();
  const fetcher = useFetcher();
  const pending = fetcher.formData?.get("theme") as Appearance["theme"] | null;
  const mode = pending ?? preferences.appearance.theme;
  const next: Record<Appearance["theme"], Appearance["theme"]> = { light: "dark", dark: "system", system: "light" };
  const Icon = mode === "light" ? Sun : mode === "dark" ? Moon : Monitor;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Theme: ${mode}. Switch to ${next[mode]}`}
      title={`Theme: ${mode}`}
      onClick={() => {
        const theme = next[mode];
        applyAppearance({ ...preferences.appearance, theme }); // instant
        fetcher.submit({ intent: "theme", theme }, { method: "post", action: "/api/preferences" });
      }}
    >
      <Icon />
    </Button>
  );
}

function Notifications() {
  const { notifications } = useAppData();
  const { money } = useFormat();
  const navigate = useNavigate();
  const count = notifications.length;
  return (
    <Dropdown
      label="Notifications"
      className="w-[340px] p-0"
      trigger={(p) => (
        <Button variant="ghost" size="icon" aria-label={`Notifications${count ? ` (${count})` : ""}`} {...p}>
          <span className="relative">
            <Bell />
            {count > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-4 text-white">
                {count > 9 ? "9+" : count}
              </span>
            )}
          </span>
        </Button>
      )}
    >
      {(close) => (
        <div>
          <div className="border-b border-border px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            <p className="text-xs text-muted-foreground">Bills, budget alerts and upcoming deadlines</p>
          </div>
          {count === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">You're all caught up.</p>
          ) : (
            <ul className="max-h-[360px] overflow-y-auto p-1">
              {notifications.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      navigate(n.href);
                    }}
                    className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-muted focus:bg-muted focus:outline-none"
                  >
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.tone === "danger" ? "bg-danger" : n.tone === "warning" ? "bg-warning" : "bg-primary")} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-foreground">{n.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {n.kind === "bill" ? money(n.detail) : n.detail}
                        {n.date && ` · ${relativeDays(n.date)}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dropdown>
  );
}

export function Header({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const { user, profile, today: todayIso, preferences } = useAppData();
  const [quickAdd, setQuickAdd] = useState(false);
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  // Same input (loader's date) and explicit locale on server and client: no hydration mismatch.
  const dateLabel = parseISODate(todayIso).toLocaleDateString(preferences.numberFormat, { weekday: "short", month: "short", day: "numeric" });

  return (
    <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-[color-mix(in_srgb,var(--background)_85%,transparent)] px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMobileNav} aria-label="Open navigation">
        <Menu />
      </Button>
      <Form action="/search" method="get" role="search" className="relative max-w-md flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          key={location.pathname === "/search" ? "search" : "other"}
          name="q"
          type="search"
          defaultValue={location.pathname === "/search" ? (params.get("q") ?? "") : ""}
          placeholder="Search transactions, accounts, notes…"
          aria-label="Search"
          className="h-9 w-full rounded-lg border border-transparent bg-muted/70 pl-9 pr-3 text-sm placeholder:text-muted-foreground focus:border-border focus:bg-card focus:outline-none focus:ring-3 focus:ring-[color-mix(in_srgb,var(--primary)_15%,transparent)]"
        />
      </Form>
      <div className="ml-auto flex items-center gap-1">
        <span className="mr-2 hidden items-center gap-1.5 text-[13px] text-muted-foreground xl:flex">
          <CalendarDays className="size-4" aria-hidden />
          <time dateTime={todayIso}>{dateLabel}</time>
        </span>
        <Button size="sm" onClick={() => setQuickAdd(true)} className="mr-1">
          <Plus /> <span className="hidden sm:inline">Quick add</span>
        </Button>
        <ThemeToggle />
        <Notifications />
        <Dropdown
          label="Account menu"
          trigger={(p) => (
            <button type="button" className="ml-1 rounded-full focus-visible:outline-2" aria-label="Open account menu" {...p}>
              <Avatar name={profile.full_name} email={user.email} url={profile.avatar_url} />
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="px-2.5 py-2">
                <p className="truncate text-[13px] font-medium">{profile.full_name || "Your account"}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
              <DropdownSeparator />
              <DropdownItem icon={<User />} onSelect={() => (close(), navigate("/settings"))}>
                Profile
              </DropdownItem>
              <DropdownItem icon={<Palette />} onSelect={() => (close(), navigate("/settings/appearance"))}>
                Appearance
              </DropdownItem>
              <DropdownItem icon={<Settings />} onSelect={() => (close(), navigate("/settings/preferences"))}>
                Preferences
              </DropdownItem>
              <DropdownSeparator />
              <Form method="post" action="/logout">
                <button
                  type="submit"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-danger hover:bg-muted focus:bg-muted focus:outline-none"
                >
                  <LogOut className="size-4" /> Sign out
                </button>
              </Form>
            </>
          )}
        </Dropdown>
      </div>
      <TransactionDialog open={quickAdd} onClose={() => setQuickAdd(false)} />
    </header>
  );
}
