import { Form, Link, redirect, useNavigation, data } from "react-router";
import type { Route } from "./+types/register";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { PasswordInput } from "~/components/auth/password-input";
import { Button } from "~/components/ui/button";
import { Field, Input } from "~/components/ui/input";
import { getSupabase } from "~/lib/auth.server";
import { parseForm, RegisterSchema } from "~/lib/validation";
import { pageTitle } from "~/lib/meta";
import { useMsg, useT } from "~/hooks/use-i18n";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "auth.register.title");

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
      user_already_exists: "auth.register.exists",
      email_exists: "auth.register.exists",
      weak_password: "auth.register.weakPassword",
      email_address_invalid: "auth.register.emailInvalid",
      email_address_not_authorized: "auth.register.emailNotAuthorized",
      signup_disabled: "auth.register.disabled",
      over_email_send_rate_limit: "auth.register.rateLimited",
    };
    const message =
      (error.code && byCode[error.code]) ??
      (error.status === 429
        ? "auth.register.rateLimited"
        : /sending .*email/i.test(error.message)
          ? "auth.register.emailFailed"
          : "auth.register.failed");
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
  const t = useT();
  const msg = useMsg();
  return (
    <AuthShell
      title={t("auth.register.heading")}
      description={t("auth.register.subheading")}
      footer={
        <>
          {t("auth.register.haveAccount")}{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            {t("auth.signIn")}
          </Link>
        </>
      }
    >
      {actionData?.error && <FormAlert>{msg(actionData.error)}</FormAlert>}
      <Form method="post" className="space-y-4" noValidate>
        <Field label={t("auth.fullName")} error={errors.fullName}>
          {(p) => <Input {...p} name="fullName" autoComplete="name" required defaultValue={values.fullName} autoFocus />}
        </Field>
        <Field label={t("auth.email")} error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" required defaultValue={values.email} />}
        </Field>
        <Field label={t("auth.password")} error={errors.password} hint={t("auth.passwordHint")}>
          {(p) => <PasswordInput {...p} name="password" autoComplete="new-password" required />}
        </Field>
        <Field label={t("auth.confirmPassword")} error={errors.confirmPassword}>
          {(p) => <PasswordInput {...p} name="confirmPassword" autoComplete="new-password" required />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          {t("auth.register.submit")}
        </Button>
        <p className="text-center text-xs text-muted-foreground">{t("auth.register.emailNote")}</p>
      </Form>
    </AuthShell>
  );
}
