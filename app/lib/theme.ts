import { z } from "zod";

/**
 * Theme engine shared by server (SSR, no flash) and browser (live preview).
 * Appearance preferences are persisted per user in Supabase.
 */

export const THEME_MODES = ["light", "dark", "system"] as const;
export const COLOR_PRESETS = ["blue", "emerald", "violet", "rose", "orange", "cyan", "slate", "custom"] as const;
export const CHART_PALETTES = ["default", "vibrant", "muted", "monochrome"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex color");

export const CustomColorsSchema = z.object({
  primary: hex.optional(),
  accent: hex.optional(),
  background: hex.optional(),
  sidebar: hex.optional(),
  card: hex.optional(),
  foreground: hex.optional(),
});
export type CustomColors = z.infer<typeof CustomColorsSchema>;

export const AppearanceSchema = z.object({
  theme: z.enum(THEME_MODES).default("system"),
  preset: z.enum(COLOR_PRESETS).default("blue"),
  custom: CustomColorsSchema.default({}),
  sidebarCollapsed: z.boolean().default(false),
  density: z.enum(DENSITIES).default("comfortable"),
  reducedMotion: z.boolean().default(false),
  chartPalette: z.enum(CHART_PALETTES).default("default"),
});
export type Appearance = z.infer<typeof AppearanceSchema>;

export const DEFAULT_APPEARANCE: Appearance = AppearanceSchema.parse({});

export function parseAppearance(value: unknown): Appearance {
  const parsed = AppearanceSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : DEFAULT_APPEARANCE;
}

export const PRESET_META: Record<Exclude<(typeof COLOR_PRESETS)[number], "custom">, { label: string; light: string; dark: string }> = {
  blue: { label: "Default Blue", light: "#2563eb", dark: "#3b82f6" },
  emerald: { label: "Emerald", light: "#059669", dark: "#10b981" },
  violet: { label: "Violet", light: "#7c3aed", dark: "#8b5cf6" },
  rose: { label: "Rose", light: "#e11d48", dark: "#f43f5e" },
  orange: { label: "Orange", light: "#ea580c", dark: "#f97316" },
  cyan: { label: "Cyan", light: "#0891b2", dark: "#06b6d4" },
  slate: { label: "Slate", light: "#334155", dark: "#94a3b8" },
};

export const CHART_PALETTE_COLORS: Record<(typeof CHART_PALETTES)[number], string[] | null> = {
  default: null, // derived from the primary color
  vibrant: ["#6366f1", "#22c55e", "#f59e0b", "#ec4899", "#06b6d4", "#ef4444"],
  muted: ["#64748b", "#7c9885", "#b59f6b", "#9b7ea4", "#6f97a8", "#b07a7a"],
  monochrome: [], // shades of primary
};

/* ---------- color math ---------- */

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r: number, g: number, b: number) {
  return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}
export function mix(a: string, b: string, weight: number) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 * (1 - weight) + r2 * weight, g1 * (1 - weight) + g2 * weight, b1 * (1 - weight) + b2 * weight);
}
function luminance(h: string) {
  const [r, g, b] = hexToRgb(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function readableOn(bg: string) {
  return luminance(bg) > 0.45 ? "#0b0d12" : "#ffffff";
}
export function isDarkColor(h: string) {
  return luminance(h) < 0.2;
}

/* ---------- variable builders ---------- */

type Vars = Record<string, string>;

function chartVars(primary: string, palette: Appearance["chartPalette"], dark: boolean): Vars {
  let colors: string[];
  if (palette === "monochrome") {
    const base = dark ? "#09090b" : "#ffffff";
    colors = [0, 0.25, 0.45, 0.6, 0.72, 0.82].map((w) => mix(primary, base, w));
  } else if (palette === "default") {
    colors = [primary, "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];
    if (primary.toLowerCase() === "#10b981" || primary.toLowerCase() === "#059669") colors[1] = "#3b82f6";
  } else {
    colors = CHART_PALETTE_COLORS[palette] ?? [];
  }
  return Object.fromEntries(colors.map((c, i) => [`--chart-${i + 1}`, c]));
}

export function themeVars(a: Appearance, mode: "light" | "dark"): Vars {
  const dark = mode === "dark";
  const presetPrimary = a.preset === "custom" ? null : PRESET_META[a.preset][mode];
  const primary = (a.preset === "custom" ? a.custom.primary : null) ?? presetPrimary ?? PRESET_META.blue[mode];
  const base = dark ? "#09090b" : "#ffffff";
  const vars: Vars = {
    "--primary": primary,
    "--primary-foreground": readableOn(primary),
    "--ring": primary,
    "--accent": mix(primary, dark ? "#111114" : "#ffffff", dark ? 0.82 : 0.9),
    "--accent-foreground": dark ? mix(primary, "#ffffff", 0.35) : mix(primary, "#000000", 0.35),
    ...chartVars(primary, a.chartPalette, dark),
  };
  if (a.preset === "custom") {
    const c = a.custom;
    if (c.accent) {
      vars["--accent"] = c.accent;
      vars["--accent-foreground"] = readableOn(c.accent);
    }
    if (c.background) {
      vars["--background"] = c.background;
      vars["--muted"] = mix(c.background, isDarkColor(c.background) ? "#ffffff" : "#000000", 0.05);
      vars["--border"] = mix(c.background, isDarkColor(c.background) ? "#ffffff" : "#000000", 0.1);
      vars["--input"] = vars["--border"];
    }
    if (c.card) {
      vars["--card"] = c.card;
      vars["--popover"] = c.card;
    }
    if (c.sidebar) {
      vars["--sidebar"] = c.sidebar;
      vars["--sidebar-foreground"] = mix(readableOn(c.sidebar), c.sidebar, 0.2);
    }
    if (c.foreground) {
      vars["--foreground"] = c.foreground;
      vars["--card-foreground"] = c.foreground;
      vars["--muted-foreground"] = mix(c.foreground, c.background ?? base, 0.45);
    }
  }
  return vars;
}

function toCss(vars: Vars) {
  return Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
}

/** CSS injected in <head> on the server so the first paint is already themed. */
export function themeStyleSheet(a: Appearance) {
  // Doubled selectors (specificity 0,2,0) so these always win over the defaults in app.css,
  // regardless of stylesheet order. Dark comes last so it wins when both match.
  return `:root:root{${toCss(themeVars(a, "light"))}}:root.dark{${toCss(themeVars(a, "dark"))}}`;
}

/** Inline, render-blocking script: resolves "system" before first paint. */
export function themeBootScript(mode: Appearance["theme"]) {
  return `(function(){try{var m=${JSON.stringify(mode)};var d=m==="dark"||(m==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;
}

/** Browser-only: apply appearance immediately (live preview / instant switch). */
export function applyAppearance(a: Appearance) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isDark = a.theme === "dark" || (a.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", isDark);
  root.dataset.density = a.density;
  root.dataset.reducedMotion = String(a.reducedMotion);
  let el = document.getElementById("theme-vars") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "theme-vars";
    document.head.appendChild(el);
  }
  el.textContent = themeStyleSheet(a);
}
