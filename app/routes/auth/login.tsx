import { Form, Link, redirect, useNavigation, useSearchParams, data } from "react-router";
import type { Route } from "./+types/login";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { PasswordInput } from "~/components/auth/password-input";
import { Button } from "~/components/ui/button";
import { Checkbox, Field, Input } from "~/components/ui/input";
import { getResponseHeaders, safeRedirectPath } from "~/lib/auth.server";
import { createServerSupabaseClient, REMEMBER_COOKIE } from "~/lib/supabase.server";
import { LoginSchema, parseForm } from "~/lib/validation";

export const meta: Route.MetaFunction = () => [{ title: "Sign in — Ledgerly" }];

export async function action({ request, context }: Route.ActionArgs) {
  const parsed = parseForm(LoginSchema, await request.formData());
  if (!parsed.success) return data({ errors: parsed.errors, error: null as string | null, unverified: false, email: parsed.values.email ?? "" }, { status: 422 });
  const { email, password, remember, redirectTo } = parsed.data;

  const headers = getResponseHeaders(context);
  // Dedicated client so the session cookie lifetime honours "Remember me".
  const supabase = createServerSupabaseClient(request, headers, { remember });
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    const unverified = error.code === "email_not_confirmed";
    const message = unverified
      ? "Please verify your email address before signing in."
      : error.code === "invalid_credentials"
        ? "Incorrect email or password."
        : error.status === 429
          ? "Too many attempts. Please wait a moment and try again."
          : "Unable to sign in right now. Please try again.";
    return data({ errors: {}, error: message, unverified, email }, { status: 400 });
  }

  headers.append(
    "Set-Cookie",
    `${REMEMBER_COOKIE}=${remember ? "1" : "0"}; Path=/; SameSite=Lax${remember ? "; Max-Age=34560000" : ""}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
  throw redirect(safeRedirectPath(redirectTo));
}

export default function Login({ actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const errors = (actionData?.errors ?? {}) as Record<string, string[] | undefined>;
  const reason = params.get("reason");
  const notice = params.get("notice");

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to your finance workspace."
      footer={
        <>
          New to Ledgerly?{" "}
          <Link to="/register" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {reason === "expired" && <FormAlert tone="info">Your session expired. Please sign in again.</FormAlert>}
      {notice === "password-updated" && <FormAlert tone="success">Password updated. Sign in with your new password.</FormAlert>}
      {notice === "verified" && <FormAlert tone="success">Email verified. You can sign in now.</FormAlert>}
      {notice === "signed-out" && <FormAlert tone="info">You were signed out on all devices.</FormAlert>}
      {notice === "deleted" && <FormAlert tone="info">Your account and all its data were deleted.</FormAlert>}
      {params.get("error") && <FormAlert>{params.get("error")}</FormAlert>}
      {actionData?.error && (
        <FormAlert>
          {actionData.error}{" "}
          {actionData.unverified && (
            <Link to={`/verify-email?email=${encodeURIComponent(actionData.email)}`} className="font-medium underline">
              Resend verification email
            </Link>
          )}
        </FormAlert>
      )}
      <Form method="post" className="space-y-4" noValidate>
        <input type="hidden" name="redirectTo" value={params.get("redirectTo") ?? "/"} />
        <Field label="Email" error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" required defaultValue={actionData?.email} autoFocus />}
        </Field>
        <Field
          label={
            <span className="flex w-full items-center justify-between">
              Password
              <Link to="/forgot-password" className="text-xs font-medium text-primary hover:underline">
                Forgot password?
              </Link>
            </span>
          }
          error={errors.password}
        >
          {(p) => <PasswordInput {...p} aria-label="Password" name="password" autoComplete="current-password" required />}
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
          <Checkbox name="remember" defaultChecked />
          Remember me on this device
        </label>
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Sign in
        </Button>
      </Form>
    </AuthShell>
  );
}
