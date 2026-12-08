import { Form, Link, redirect, useNavigation, data } from "react-router";
import type { Route } from "./+types/register";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { PasswordInput } from "~/components/auth/password-input";
import { Button } from "~/components/ui/button";
import { Field, Input } from "~/components/ui/input";
import { getSupabase } from "~/lib/auth.server";
import { parseForm, RegisterSchema } from "~/lib/validation";

export const meta: Route.MetaFunction = () => [{ title: "Create account — Ledgerly" }];

export async function action({ request, context }: Route.ActionArgs) {
  const parsed = parseForm(RegisterSchema, await request.formData());
  if (!parsed.success) return data({ errors: parsed.errors, error: null as string | null, values: parsed.values }, { status: 422 });
  const { fullName, email, password } = parsed.data;
  const origin = new URL(request.url).origin;

  const supabase = getSupabase(context);
  const { data: result, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, emailRedirectTo: `${origin}/auth/callback?next=/` },
  });

  if (error) {
    const byCode: Record<string, string> = {
      user_already_exists: "An account with this email already exists.",
      email_exists: "An account with this email already exists.",
      weak_password: "Please choose a stronger password.",
      email_address_invalid: "This email address can't be used. Please use a different one.",
      email_address_not_authorized: "We can't send email to this address yet. Please use a different one or contact support.",
      signup_disabled: "Sign-ups are currently disabled.",
      over_email_send_rate_limit: "Too many sign-up attempts. Please try again in a little while.",
    };
    const message =
      (error.code && byCode[error.code]) ??
      (error.status === 429
        ? "Too many sign-up attempts. Please try again later."
        : /sending .*email/i.test(error.message)
          ? "We couldn't send the confirmation email. Please try again later."
          : "We could not create your account. Please try again.");
    return data({ errors: {}, error: message, values: { fullName, email } }, { status: 400 });
  }

  // Email confirmation disabled in Supabase → a session exists already.
  if (result.session) throw redirect("/");
  throw redirect(`/verify-email?email=${encodeURIComponent(email)}`);
}

export default function Register({ actionData }: Route.ComponentProps) {
  const submitting = useNavigation().state === "submitting";
  const errors = (actionData?.errors ?? {}) as Record<string, string[] | undefined>;
  const values = (actionData?.values ?? {}) as Record<string, string>;
  return (
    <AuthShell
      title="Create your account"
      description="Start planning your finances in minutes."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      {actionData?.error && <FormAlert>{actionData.error}</FormAlert>}
      <Form method="post" className="space-y-4" noValidate>
        <Field label="Full name" error={errors.fullName}>
          {(p) => <Input {...p} name="fullName" autoComplete="name" required defaultValue={values.fullName} autoFocus />}
        </Field>
        <Field label="Email" error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" required defaultValue={values.email} />}
        </Field>
        <Field label="Password" error={errors.password} hint="At least 8 characters with a letter and a number.">
          {(p) => <PasswordInput {...p} name="password" autoComplete="new-password" required />}
        </Field>
        <Field label="Confirm password" error={errors.confirmPassword}>
          {(p) => <PasswordInput {...p} name="confirmPassword" autoComplete="new-password" required />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Create account
        </Button>
        <p className="text-center text-xs text-muted-foreground">We'll send you an email to verify your address.</p>
      </Form>
    </AuthShell>
  );
}
