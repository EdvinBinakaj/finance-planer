import { Form, Link, redirect, useNavigation, data } from "react-router";
import type { Route } from "./+types/reset-password";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { PasswordInput } from "~/components/auth/password-input";
import { Button } from "~/components/ui/button";
import { Field } from "~/components/ui/input";
import { getSupabase } from "~/lib/auth.server";
import { parseForm, ResetPasswordSchema } from "~/lib/validation";

export const meta: Route.MetaFunction = () => [{ title: "Choose a new password — Ledgerly" }];

/** Reached from the recovery email via /auth/callback, which established a session. */
export async function loader({ context }: Route.LoaderArgs) {
  const { data: u } = await getSupabase(context).auth.getUser();
  return { hasSession: !!u.user, email: u.user?.email ?? null };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return data({ errors: {}, error: "Your reset link has expired. Please request a new one." }, { status: 401 });
  const parsed = parseForm(ResetPasswordSchema, await request.formData());
  if (!parsed.success) return data({ errors: parsed.errors, error: null as string | null }, { status: 422 });
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const message = error.code === "same_password" ? "Choose a password different from your current one." : "Could not update your password. Please try again.";
    return data({ errors: {}, error: message }, { status: 400 });
  }
  await supabase.auth.signOut({ scope: "others" });
  throw redirect("/?notice=password-updated");
}

export default function ResetPassword({ loaderData, actionData }: Route.ComponentProps) {
  const submitting = useNavigation().state === "submitting";
  const errors = (actionData?.errors ?? {}) as Record<string, string[] | undefined>;
  if (!loaderData.hasSession) {
    return (
      <AuthShell title="Link expired" description="This password reset link is invalid or has expired.">
        <Link to="/forgot-password" className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-primary text-sm font-medium text-primary-foreground">
          Request a new link
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password" description={loaderData.email ? `For ${loaderData.email}` : undefined}>
      {actionData?.error && <FormAlert>{actionData.error}</FormAlert>}
      <Form method="post" className="space-y-4" noValidate>
        <Field label="New password" error={errors.password} hint="At least 8 characters with a letter and a number.">
          {(p) => <PasswordInput {...p} name="password" autoComplete="new-password" required autoFocus />}
        </Field>
        <Field label="Confirm new password" error={errors.confirmPassword}>
          {(p) => <PasswordInput {...p} name="confirmPassword" autoComplete="new-password" required />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Update password
        </Button>
      </Form>
    </AuthShell>
  );
}
