import { timingSafeEqual } from "node:crypto";
import { data } from "react-router";
import type { Route } from "./+types/cron-recurring";
import { getServerEnv } from "~/lib/env.server";
import { createAdminSupabaseClient } from "~/lib/supabase.admin.server";

/**
 * Scheduled job endpoint (alternative to the pg_cron job created by the
 * migration). Call with `Authorization: Bearer $CRON_SECRET`, e.g. from
 * Vercel Cron / GitHub Actions. Idempotent: running it twice is harmless.
 */
export async function action({ request }: Route.ActionArgs) {
  const { CRON_SECRET } = getServerEnv();
  if (!CRON_SECRET || CRON_SECRET.length < 16) throw data("Cron endpoint disabled", { status: 404 });
  const given = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(CRON_SECRET);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw data("Unauthorized", { status: 401 });

  const admin = createAdminSupabaseClient();
  const { data: created, error } = await admin.rpc("generate_all_recurring");
  if (error) {
    console.error("[cron] recurring generation failed:", error.code);
    throw data("Job failed", { status: 500 });
  }
  return Response.json({ ok: true, created });
}

export function loader() {
  throw data("Method not allowed", { status: 405 });
}
