import { Form, Link, useNavigation, useSearchParams, data } from "react-router";
import { MailCheck } from "lucide-react";
import type { Route } from "./+types/verify-email";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { Button } from "~/components/ui/button";
import { Field, Input } from "~/components/ui/input";
import { getSupabase } from "~/lib/auth.server";
import { ForgotPasswordSchema, parseForm } from "~/lib/validation";
import { Trans } from "react-i18next";
import { pageTitle } from "~/lib/meta";
import { useMsg, useT } from "~/hooks/use-i18n";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "auth.verify.title");

export async function action({ request, context }: Route.ActionArgs) {
  const parsed = parseForm(ForgotPasswordSchema, await request.formData());
  if (!parsed.success) return data({ errors: parsed.errors, sent: false, error: null as string | null }, { status: 422 });
  const origin = new URL(request.url).origin;
  const { error } = await getSupabase(context).auth.resend({
    type: "signup",
    email: parsed.data.email,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/` },
  });
  if (error) {
    return data(
      { errors: {}, sent: false, error: error.status === 429 ? "auth.verify.rateLimited" : "auth.verify.failed" },
      { status: 400 },
    );
  }
  return { errors: {}, sent: true, error: null };
}

export default function VerifyEmail({ actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const email = params.get("email") ?? "";
  const submitting = useNavigation().state === "submitting";
  const errors = (actionData?.errors ?? {}) as Record<string, string[] | undefined>;
  const t = useT();
  const msg = useMsg();
  return (
    <AuthShell
      title={t("auth.verify.heading")}
      description={
        email ? (
          <Trans i18nKey="auth.verify.sentTo" values={{ email }} components={{ strong: <span className="font-medium text-foreground" /> }} />
        ) : (
          t("auth.verify.sent")
        )
      }
      footer={
        <Link to="/login" className="font-medium text-primary hover:underline">
          {t("auth.backToSignIn")}
        </Link>
      }
    >
      <div className="mb-6 flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
        <MailCheck className="size-6" aria-hidden />
      </div>
      {actionData?.sent && <FormAlert tone="success">{t("auth.verify.resent")}</FormAlert>}
      {actionData?.error && <FormAlert>{msg(actionData.error)}</FormAlert>}
      <Form method="post" className="space-y-3" noValidate>
        <p className="text-[13px] text-muted-foreground">{t("auth.verify.didntGetIt")}</p>
        <Field label={t("auth.email")} error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" defaultValue={email} required />}
        </Field>
        <Button type="submit" variant="outline" className="w-full" loading={submitting}>
          {t("auth.resendVerification")}
        </Button>
      </Form>
    </AuthShell>
  );
}
