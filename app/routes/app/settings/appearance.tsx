import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Check, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import type { Route } from "./+types/appearance";
import {
  applyAppearance,
  CHART_PALETTE_COLORS,
  CHART_PALETTES,
  DEFAULT_APPEARANCE,
  PRESET_META,
  themeVars,
  type Appearance,
  type CustomColors,
} from "~/lib/theme";
import { useAppData } from "~/hooks/use-app-data";
import { useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/input";
import { Segmented } from "~/components/ui/segmented";
import { cn } from "~/components/ui/cn";

export const meta: Route.MetaFunction = () => [{ title: "Appearance — Ledgerly" }];

const CUSTOM_FIELDS: { key: keyof CustomColors; label: string; varName: string }[] = [
  { key: "primary", label: "Primary", varName: "--primary" },
  { key: "accent", label: "Accent", varName: "--accent" },
  { key: "background", label: "Background", varName: "--background" },
  { key: "sidebar", label: "Sidebar", varName: "--sidebar" },
  { key: "card", label: "Cards", varName: "--card" },
  { key: "foreground", label: "Text", varName: "--foreground" },
];

/** Follows the OS color scheme after hydration (server and first client render agree on "light"). */
function useSystemDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setDark(mq.matches);
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return dark;
}

export default function AppearanceSettings() {
  const { preferences } = useAppData();
  const saved = preferences.appearance;
  const [draft, setDraft] = useState<Appearance>(saved);
  const fetcher = useFetcher();
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  useFetcherToast(fetcher);

  // Live preview: apply every change immediately; revert unsaved changes when leaving the page.
  const [computed, setComputed] = useState<Record<string, string>>({});
  useEffect(() => {
    applyAppearance(draft);
    const cs = getComputedStyle(document.documentElement);
    setComputed(Object.fromEntries(CUSTOM_FIELDS.map((f) => [f.key, cs.getPropertyValue(f.varName).trim()])));
  }, [draft]);
  useEffect(() => () => applyAppearance(savedRef.current), []);

  const update = (patch: Partial<Appearance>) => setDraft((d) => ({ ...d, ...patch }));
  const systemDark = useSystemDark();
  const mode: "light" | "dark" = draft.theme === "system" ? (systemDark ? "dark" : "light") : draft.theme;
  const vars = useMemo(() => themeVars(draft, mode), [draft, mode]);
  const chartColors = [1, 2, 3, 4, 5, 6].map((i) => vars[`--chart-${i}` as keyof typeof vars] as string);

  const save = () => fetcher.submit({ intent: "appearance", appearance: JSON.stringify(draft) }, { method: "post", action: "/api/preferences" });

  return (
    <>
      <Card>
        <CardHeader title="Theme" description="Choose light, dark, or follow your system setting." />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Theme mode">
            {(
              [
                ["light", "Light", Sun],
                ["dark", "Dark", Moon],
                ["system", "System", Monitor],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={draft.theme === value}
                onClick={() => update({ theme: value })}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-3 text-left text-[13px] font-medium transition",
                  draft.theme === value ? "border-primary ring-2 ring-[color-mix(in_srgb,var(--primary)_25%,transparent)]" : "border-border hover:bg-muted",
                )}
              >
                <span className={cn("flex size-9 items-center justify-center rounded-lg", value === "dark" ? "bg-slate-900 text-slate-100" : value === "light" ? "border border-border bg-white text-slate-700" : "bg-gradient-to-br from-white to-slate-900 text-slate-500")}>
                  <Icon className="size-4" />
                </span>
                {label}
              </button>
            ))}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Color" description="A preset color scheme, or your own colors." />
        <CardBody className="space-y-5">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color preset">
            {(Object.keys(PRESET_META) as (keyof typeof PRESET_META)[]).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={draft.preset === p}
                onClick={() => update({ preset: p })}
                className={cn(
                  "flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-[13px] font-medium transition",
                  draft.preset === p ? "border-primary bg-accent" : "border-border hover:bg-muted",
                )}
              >
                <span className="flex size-5 items-center justify-center rounded-full text-white" style={{ background: PRESET_META[p][mode] }}>
                  {draft.preset === p && <Check className="size-3" />}
                </span>
                {PRESET_META[p].label}
              </button>
            ))}
            <button
              type="button"
              role="radio"
              aria-checked={draft.preset === "custom"}
              onClick={() => update({ preset: "custom", custom: { primary: vars["--primary"], ...draft.custom } })}
              className={cn(
                "flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-[13px] font-medium transition",
                draft.preset === "custom" ? "border-primary bg-accent" : "border-border hover:bg-muted",
              )}
            >
              <span className="size-5 rounded-full bg-[conic-gradient(#ef4444,#f59e0b,#10b981,#06b6d4,#6366f1,#ec4899,#ef4444)]" />
              Custom
            </button>
          </div>

          {draft.preset === "custom" && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {CUSTOM_FIELDS.map((f) => {
                const value = draft.custom[f.key] ?? computed[f.key] ?? "";
                const isSet = !!draft.custom[f.key];
                return (
                  <div key={f.key} className="flex items-center gap-3 rounded-lg border border-border p-2.5">
                    <input
                      type="color"
                      aria-label={`${f.label} color`}
                      value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
                      onChange={(e) => update({ custom: { ...draft.custom, [f.key]: e.target.value } })}
                      className="size-8 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{f.label}</div>
                      <div className="font-mono text-xs uppercase text-muted-foreground">{isSet ? value : `Automatic${value ? ` · ${value}` : ""}`}</div>
                    </div>
                    {isSet && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Reset ${f.label} color`}
                        onClick={() => {
                          const next = { ...draft.custom };
                          delete next[f.key];
                          update({ custom: next });
                        }}
                      >
                        <RotateCcw />
                      </Button>
                    )}
                  </div>
                );
              })}
              <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">
                Colors left on “Automatic” are derived from your primary color. Text on colored surfaces picks black or white automatically for contrast.
              </p>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Charts" description="Color palette used for chart series." />
        <CardBody className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Chart palette">
            {CHART_PALETTES.map((p) => {
              const preview = p === draft.chartPalette ? chartColors : CHART_PALETTE_COLORS[p]?.length ? CHART_PALETTE_COLORS[p]! : themeVarsPreview(draft, mode, p);
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={draft.chartPalette === p}
                  onClick={() => update({ chartPalette: p })}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-lg border p-3 text-[13px] font-medium capitalize transition",
                    draft.chartPalette === p ? "border-primary bg-accent" : "border-border hover:bg-muted",
                  )}
                >
                  {p === "default" ? "Default (from theme)" : p}
                  <span className="flex gap-1">
                    {preview.map((c, i) => (
                      <span key={i} className="h-4 w-2.5 rounded-sm" style={{ background: c }} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Layout & accessibility" />
        <CardBody className="divide-y divide-border">
          <Row label="Density" hint="Compact shows more on screen.">
            <Segmented
              label="Density"
              value={draft.density}
              onChange={(v) => update({ density: v })}
              options={[
                { value: "comfortable", label: "Comfortable" },
                { value: "compact", label: "Compact" },
              ]}
            />
          </Row>
          <Row label="Collapsed sidebar" hint="Show only icons in the sidebar.">
            <Switch label="Collapsed sidebar" checked={draft.sidebarCollapsed} onChange={(v) => update({ sidebarCollapsed: v })} />
          </Row>
          <Row label="Reduce motion" hint="Minimise animations and transitions.">
            <Switch label="Reduce motion" checked={draft.reducedMotion} onChange={(v) => update({ reducedMotion: v })} />
          </Row>
        </CardBody>
      </Card>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
        <span className="mr-auto text-[13px] text-muted-foreground">{dirty ? "You have unsaved changes — this is a live preview." : "All changes saved."}</span>
        <Button variant="ghost" onClick={() => setDraft(DEFAULT_APPEARANCE)}>
          Reset to defaults
        </Button>
        <Button variant="outline" disabled={!dirty} onClick={() => setDraft(saved)}>
          Discard
        </Button>
        <Button disabled={!dirty} loading={fetcher.state !== "idle"} onClick={save}>
          Save appearance
        </Button>
      </div>
    </>
  );
}

function themeVarsPreview(a: Appearance, mode: "light" | "dark", palette: Appearance["chartPalette"]) {
  const v = themeVars({ ...a, chartPalette: palette }, mode);
  return [1, 2, 3, 4, 5, 6].map((i) => v[`--chart-${i}` as keyof typeof v] as string);
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div>
        <div className="text-[13px] font-medium">{label}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
