import { Form, Link, useNavigation, data } from "react-router";
import type { Route } from "./+types/forgot-password";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { Button } from "~/components/ui/button";
import { Field, Input } from "~/components/ui/input";
import { getSupabase } from "~/lib/auth.server";
import { ForgotPasswordSchema, parseForm } from "~/lib/validation";
import { pageTitle } from "~/lib/meta";
import { useMsg, useT } from "~/hooks/use-i18n";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "auth.forgot.title");

export async function action({ request, context }: Route.ActionArgs) {
  const parsed = parseForm(ForgotPasswordSchema, await request.formData());
  if (!parsed.success) return data({ errors: parsed.errors, sent: false, error: null as string | null }, { status: 422 });
  const origin = new URL(request.url).origin;
  const { error } = await getSupabase(context).auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  if (error && error.status === 429) {
    return data({ errors: {}, sent: false, error: "auth.forgot.rateLimited" }, { status: 429 });
  }
  // Same response whether or not the address exists (no account enumeration).
  return { errors: {}, sent: true, error: null };
}

export default function ForgotPassword({ actionData }: Route.ComponentProps) {
  const submitting = useNavigation().state === "submitting";
  const errors = (actionData?.errors ?? {}) as Record<string, string[] | undefined>;
  const t = useT();
  const msg = useMsg();
  return (
    <AuthShell
      title={t("auth.forgot.heading")}
      description={t("auth.forgot.subheading")}
      footer={
        <Link to="/login" className="font-medium text-primary hover:underline">
          {t("auth.backToSignIn")}
        </Link>
      }
    >
      {actionData?.sent ? (
        <FormAlert tone="success">{t("auth.forgot.sent")}</FormAlert>
      ) : (
        <>
          {actionData?.error && <FormAlert>{msg(actionData.error)}</FormAlert>}
          <Form method="post" className="space-y-4" noValidate>
            <Field label={t("auth.email")} error={errors.email}>
              {(p) => <Input {...p} name="email" type="email" autoComplete="email" required autoFocus />}
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={submitting}>
              {t("auth.forgot.submit")}
            </Button>
          </Form>
        </>
      )}
    </AuthShell>
  );
}
