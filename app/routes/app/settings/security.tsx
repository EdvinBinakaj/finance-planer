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

export const meta: Route.MetaFunction = () => [{ title: "Security — Ledgerly" }];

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
    if (check.error) return invalid({ currentPassword: ["Current password is incorrect"] }, undefined, intent);
    if (parsed.data.currentPassword === parsed.data.password) return invalid({ password: ["Choose a password different from your current one"] }, undefined, intent);
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) return fail(error.status === 422 ? "That password is not allowed. Choose a stronger one." : "Could not update password. Please try again.", 400, intent);
    return ok("Password updated", { intent });
  }

  if (intent === "reset-email") {
    const origin = new URL(request.url).origin;
    const { error } = await supabase.auth.resetPasswordForEmail(user.email!, { redirectTo: `${origin}/auth/callback?next=/reset-password` });
    if (error) return fail(error.status === 429 ? "Too many requests. Please wait a minute and try again." : "Could not send the email. Please try again.", 400, intent);
    return ok(`Reset link sent to ${user.email}`, { intent });
  }

  if (intent === "signout-others") {
    const { error } = await supabase.auth.signOut({ scope: "others" });
    if (error) return fail("Could not sign out other sessions.", 400, intent);
    return ok("Signed out of all other devices", { intent });
  }

  if (intent === "signout-all") {
    await supabase.auth.signOut({ scope: "global" });
    throw redirect("/login?notice=signed-out");
  }
  throw data("Unknown action", { status: 400 });
}

export default function Security() {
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
        <CardHeader title="Change password" description="You'll stay signed in on this device." />
        <CardBody>
          <pw.Form ref={formRef} method="post" className="grid max-w-md gap-4" noValidate>
            <input type="hidden" name="intent" value="change-password" />
            <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
            <Field label="Current password" error={errors.currentPassword}>
              {(p) => <PasswordInput {...p} name="currentPassword" autoComplete="current-password" required />}
            </Field>
            <Field label="New password" error={errors.password} hint="At least 8 characters with a letter and a number.">
              {(p) => <PasswordInput {...p} name="password" autoComplete="new-password" required />}
            </Field>
            <Field label="Confirm new password" error={errors.confirmPassword}>
              {(p) => <PasswordInput {...p} name="confirmPassword" autoComplete="new-password" required />}
            </Field>
            <div>
              <Button type="submit" loading={pw.state !== "idle"}>
                <KeyRound /> Update password
              </Button>
            </div>
          </pw.Form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Password reset email" description={`Send a secure reset link to ${user.email}.`} />
        <CardBody>
          <Button variant="outline" loading={reset.state !== "idle"} onClick={() => reset.submit({ intent: "reset-email" }, { method: "post" })}>
            <Mail /> Send reset link
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Sessions" description="Sign out of Ledgerly on this or other devices." />
        <CardBody className="flex flex-wrap gap-2">
          <Form method="post" action="/logout">
            <Button type="submit" variant="outline">
              <LogOut /> Sign out of this device
            </Button>
          </Form>
          <ConfirmAction
            trigger={(open) => (
              <Button variant="outline" onClick={open}>
                <MonitorSmartphone /> Sign out other devices
              </Button>
            )}
            title="Sign out other devices?"
            description="Every other browser and device signed in to your account will be signed out. This device stays signed in."
            confirmLabel="Sign out others"
            tone="primary"
            fields={{ intent: "signout-others" }}
          />
          <ConfirmAction
            trigger={(open) => (
              <Button variant="ghost" className="text-danger" onClick={open}>
                <LogOut /> Sign out everywhere
              </Button>
            )}
            title="Sign out everywhere?"
            description="All sessions, including this one, will end. You'll need to sign in again."
            confirmLabel="Sign out everywhere"
            fields={{ intent: "signout-all" }}
          />
        </CardBody>
      </Card>
    </>
  );
}
