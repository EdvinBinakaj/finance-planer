import { z } from "zod";

/**
 * Server-only environment. Never import this module from browser code:
 * the `.server.ts` suffix makes the bundler refuse to ship it to the client.
 */
const EnvSchema = z.object({
  SUPABASE_URL: z.url("SUPABASE_URL must be a valid URL"),
  SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .min(20, "SUPABASE_PUBLISHABLE_KEY is missing")
    .refine((v) => !v.startsWith("YOUR_"), "SUPABASE_PUBLISHABLE_KEY still has its placeholder value"),
  SUPABASE_SECRET_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
});

export type ServerEnv = z.infer<typeof EnvSchema>;

let cached: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Report only which variables are wrong, never their values.
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}\nSee .env.example.`);
  }
  cached = parsed.data;
  return cached;
}

/** The only values that may ever be sent to the browser. */
export function getPublicEnv() {
  const env = getServerEnv();
  return { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_PUBLISHABLE_KEY };
}

export type { PublicEnv } from "./public-env";
