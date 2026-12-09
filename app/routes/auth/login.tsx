import { Form, Link, redirect, useNavigation, useSearchParams, data } from "react-router";
import type { Route } from "./+types/login";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { PasswordInput } from "~/components/auth/password-input";
import { Button } from "~/components/ui/button";
import { Checkbox, Field, Input } from "~/components/ui/input";
import { getResponseHeaders, safeRedirectPath } from "~/lib/auth.server";
import { createServerSupabaseClient, REMEMBER_COOKIE } from "~/lib/supabase.server";
import { LoginSchema, parseForm } from "~/lib/validation";
import { pageTitle } from "~/lib/meta";
import { useMsg, useT } from "~/hooks/use-i18n";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "auth.login.title");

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
      ? "auth.login.unverified"
      : error.code === "invalid_credentials"
        ? "auth.login.invalid"
        : error.status === 429
          ? "auth.login.rateLimited"
          : "auth.login.failed";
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
  const t = useT();
  const msg = useMsg();

  return (
    <AuthShell
      title={t("auth.login.heading")}
      description={t("auth.login.subheading")}
      footer={
        <>
          {t("auth.login.newHere")}{" "}
          <Link to="/register" className="font-medium text-primary hover:underline">
            {t("auth.login.createAccount")}
          </Link>
        </>
      }
    >
      {reason === "expired" && <FormAlert tone="info">{t("auth.login.expired")}</FormAlert>}
      {notice === "password-updated" && <FormAlert tone="success">{t("auth.login.passwordUpdated")}</FormAlert>}
      {notice === "verified" && <FormAlert tone="success">{t("auth.login.verified")}</FormAlert>}
      {notice === "signed-out" && <FormAlert tone="info">{t("auth.login.signedOutEverywhere")}</FormAlert>}
      {notice === "deleted" && <FormAlert tone="info">{t("auth.login.deleted")}</FormAlert>}
      {params.get("error") && <FormAlert>{msg(params.get("error"))}</FormAlert>}
      {actionData?.error && (
        <FormAlert>
          {msg(actionData.error)}{" "}
          {actionData.unverified && (
            <Link to={`/verify-email?email=${encodeURIComponent(actionData.email)}`} className="font-medium underline">
              {t("auth.resendVerification")}
            </Link>
          )}
        </FormAlert>
      )}
      <Form method="post" className="space-y-4" noValidate>
        <input type="hidden" name="redirectTo" value={params.get("redirectTo") ?? "/"} />
        <Field label={t("auth.email")} error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" required defaultValue={actionData?.email} autoFocus />}
        </Field>
        <Field
          label={
            <span className="flex w-full items-center justify-between">
              {t("auth.password")}
              <Link to="/forgot-password" className="text-xs font-medium text-primary hover:underline">
                {t("auth.login.forgot")}
              </Link>
            </span>
          }
          error={errors.password}
        >
          {(p) => <PasswordInput {...p} aria-label={t("auth.password")} name="password" autoComplete="current-password" required />}
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
          <Checkbox name="remember" defaultChecked />
          {t("auth.login.remember")}
        </label>
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          {t("auth.signIn")}
        </Button>
      </Form>
    </AuthShell>
  );
}
