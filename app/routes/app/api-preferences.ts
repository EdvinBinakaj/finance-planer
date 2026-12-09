import { data } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/api-preferences";
import { getSupabase, getUser } from "~/lib/auth.server";
import { dbMessage, getProfile } from "~/lib/finance.server";
import { AppearanceSchema, THEME_MODES } from "~/lib/theme";
import { DASHBOARD_WIDGETS, type Preferences } from "~/lib/validation";

const Intent = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("theme"), theme: z.enum(THEME_MODES) }),
  z.object({ intent: z.literal("sidebar"), sidebarCollapsed: z.enum(["true", "false"]) }),
  z.object({ intent: z.literal("appearance"), appearance: z.string() }),
  z.object({ intent: z.literal("widgets"), widgets: z.string() }),
]);

/** Background preference updates (fetchers): theme toggle, sidebar, appearance, dashboard widgets. */
export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const parsed = Intent.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return data({ ok: false as const, error: "errors.invalidPreferences" }, { status: 400 });

  const { preferences } = await getProfile(supabase, user.id);
  const next: Preferences = structuredClone(preferences);
  const input = parsed.data;
  if (input.intent === "theme") next.appearance.theme = input.theme;
  if (input.intent === "sidebar") next.appearance.sidebarCollapsed = input.sidebarCollapsed === "true";
  if (input.intent === "appearance") {
    let raw: unknown;
    try {
      raw = JSON.parse(input.appearance);
    } catch {
      return data({ ok: false as const, error: "errors.invalidPreferences" }, { status: 400 });
    }
    const a = AppearanceSchema.safeParse(raw);
    if (!a.success) return data({ ok: false as const, error: "errors.invalidPreferences" }, { status: 400 });
    next.appearance = a.data;
  }
  if (input.intent === "widgets") {
    const w = z.array(z.enum(DASHBOARD_WIDGETS)).safeParse(input.widgets ? input.widgets.split(",") : []);
    if (!w.success) return data({ ok: false as const, error: "errors.invalidPreferences" }, { status: 400 });
    next.dashboardWidgets = w.data;
  }

  const { error } = await supabase.from("profiles").update({ preferences: next }).eq("id", user.id);
  if (error) return data({ ok: false as const, error: dbMessage(error) }, { status: 400 });
  return { ok: true as const, message: input.intent === "appearance" ? "settings.appearance.msg.saved" : input.intent === "widgets" ? "dashboard.msg.updated" : undefined };
}

export function loader() {
  throw data("errors.notFoundText", { status: 404 });
}
