import { useRef } from "react";
import { Form, useFetcher, data, redirect } from "react-router";
import { KeyRound, LogOut, Mail, MonitorSmartphone } from "lucide-react";
import type { Route } from "./+types/security";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, invalid, ok, str } from "~/lib/finance.server";
import { ChangePasswordSchema, parseForm } from "~/lib/validation";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Field } from "~/components/ui/input";
import { PasswordInput } from "~/components/auth/password-input";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "settings.tabs.security");

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "change-password") {
    const parsed = parseForm(ChangePasswordSchema, form);
    if (!parsed.success) return invalid(parsed.errors, undefined, intent);
    // Re-authenticate with the current password before allowing the change.
    const check = await supabase.auth.signInWithPassword({ email: user.email!, password: parsed.data.currentPassword });
    if (check.error) return invalid({ currentPassword: ["validation.currentPasswordWrong"] }, undefined, intent);
    if (parsed.data.currentPassword === parsed.data.password) return invalid({ password: ["auth.reset.samePassword"] }, undefined, intent);
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) return fail(error.status === 422 ? "auth.register.weakPassword" : "auth.reset.failed", 400, intent);
    return ok("settings.security.msg.passwordUpdated", { intent });
  }

  if (intent === "reset-email") {
    const origin = new URL(request.url).origin;
    const { error } = await supabase.auth.resetPasswordForEmail(user.email!, { redirectTo: `${origin}/auth/callback?next=/reset-password` });
    if (error) return fail(error.status === 429 ? "auth.forgot.rateLimited" : "settings.security.msg.emailFailed", 400, intent);
    return ok("settings.security.msg.resetSent", { intent, params: { email: user.email ?? "" } });
  }

  if (intent === "signout-others") {
    const { error } = await supabase.auth.signOut({ scope: "others" });
    if (error) return fail("settings.security.msg.signOutFailed", 400, intent);
    return ok("settings.security.msg.signedOutOthers", { intent });
  }

  if (intent === "signout-all") {
    await supabase.auth.signOut({ scope: "global" });
    throw redirect("/login?notice=signed-out");
  }
  throw data("errors.unknownAction", { status: 400 });
}

export default function Security() {
  const t = useT();
  const { user } = useAppData();
  const pw = useFetcher();
  const formRef = useRef<HTMLFormElement>(null);
  useFetcherToast(pw, () => formRef.current?.reset());
  const errors = fieldErrors(pw.data);
  const reset = useFetcher();
  useFetcherToast(reset);

  return (
    <>
      <Card>
        <CardHeader title={t("settings.security.changePassword")} description={t("settings.security.changePasswordText")} />
        <CardBody>
          <pw.Form ref={formRef} method="post" className="grid max-w-md gap-4" noValidate>
            <input type="hidden" name="intent" value="change-password" />
            <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
            <Field label={t("settings.security.currentPassword")} error={errors.currentPassword}>
              {(p) => <PasswordInput {...p} name="currentPassword" autoComplete="current-password" required />}
            </Field>
            <Field label={t("auth.newPassword")} error={errors.password} hint={t("auth.passwordHint")}>
              {(p) => <PasswordInput {...p} name="password" autoComplete="new-password" required />}
            </Field>
            <Field label={t("auth.confirmNewPassword")} error={errors.confirmPassword}>
              {(p) => <PasswordInput {...p} name="confirmPassword" autoComplete="new-password" required />}
            </Field>
            <div>
              <Button type="submit" loading={pw.state !== "idle"}>
                <KeyRound /> {t("auth.updatePassword")}
              </Button>
            </div>
          </pw.Form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("settings.security.resetEmail")} description={t("settings.security.resetEmailText", { email: user.email })} />
        <CardBody>
          <Button variant="outline" loading={reset.state !== "idle"} onClick={() => reset.submit({ intent: "reset-email" }, { method: "post" })}>
            <Mail /> {t("auth.forgot.submit")}
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("settings.security.sessions")} description={t("settings.security.sessionsText")} />
        <CardBody className="flex flex-wrap gap-2">
          <Form method="post" action="/logout">
            <Button type="submit" variant="outline">
              <LogOut /> {t("settings.security.signOutThis")}
            </Button>
          </Form>
          <ConfirmAction
            trigger={(open) => (
              <Button variant="outline" onClick={open}>
                <MonitorSmartphone /> {t("settings.security.signOutOthers")}
              </Button>
            )}
            title={t("settings.security.signOutOthersTitle")}
            description={t("settings.security.signOutOthersText")}
            confirmLabel={t("settings.security.signOutOthersConfirm")}
            tone="primary"
            fields={{ intent: "signout-others" }}
          />
          <ConfirmAction
            trigger={(open) => (
              <Button variant="ghost" className="text-danger" onClick={open}>
                <LogOut /> {t("settings.security.signOutAll")}
              </Button>
            )}
            title={t("settings.security.signOutAllTitle")}
            description={t("settings.security.signOutAllText")}
            confirmLabel={t("settings.security.signOutAll")}
            fields={{ intent: "signout-all" }}
          />
        </CardBody>
      </Card>
    </>
  );
}
