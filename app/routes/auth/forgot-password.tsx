import { Form, Link, useNavigation, data } from "react-router";
import type { Route } from "./+types/forgot-password";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { Button } from "~/components/ui/button";
import { Field, Input } from "~/components/ui/input";
import { getSupabase } from "~/lib/auth.server";
import { ForgotPasswordSchema, parseForm } from "~/lib/validation";

export const meta: Route.MetaFunction = () => [{ title: "Reset password — Ledgerly" }];

export async function action({ request, context }: Route.ActionArgs) {
  const parsed = parseForm(ForgotPasswordSchema, await request.formData());
  if (!parsed.success) return data({ errors: parsed.errors, sent: false, error: null as string | null }, { status: 422 });
  const origin = new URL(request.url).origin;
  const { error } = await getSupabase(context).auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  if (error && error.status === 429) {
    return data({ errors: {}, sent: false, error: "Too many requests. Please wait a minute and try again." }, { status: 429 });
  }
  // Same response whether or not the address exists (no account enumeration).
  return { errors: {}, sent: true, error: null };
}

export default function ForgotPassword({ actionData }: Route.ComponentProps) {
  const submitting = useNavigation().state === "submitting";
  const errors = (actionData?.errors ?? {}) as Record<string, string[] | undefined>;
  return (
    <AuthShell
      title="Forgot your password?"
      description="Enter your email and we'll send you a secure reset link."
      footer={
        <Link to="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      }
    >
      {actionData?.sent ? (
        <FormAlert tone="success">If an account exists for that email, a reset link is on its way. Open it in this browser.</FormAlert>
      ) : (
        <>
          {actionData?.error && <FormAlert>{actionData.error}</FormAlert>}
          <Form method="post" className="space-y-4" noValidate>
            <Field label="Email" error={errors.email}>
              {(p) => <Input {...p} name="email" type="email" autoComplete="email" required autoFocus />}
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={submitting}>
              Send reset link
            </Button>
          </Form>
        </>
      )}
    </AuthShell>
  );
}
