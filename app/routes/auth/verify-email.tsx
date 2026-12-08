import { Form, Link, useNavigation, useSearchParams, data } from "react-router";
import { MailCheck } from "lucide-react";
import type { Route } from "./+types/verify-email";
import { AuthShell, FormAlert } from "~/components/auth/auth-shell";
import { Button } from "~/components/ui/button";
import { Field, Input } from "~/components/ui/input";
import { getSupabase } from "~/lib/auth.server";
import { ForgotPasswordSchema, parseForm } from "~/lib/validation";

export const meta: Route.MetaFunction = () => [{ title: "Verify your email — Ledgerly" }];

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
      { errors: {}, sent: false, error: error.status === 429 ? "Please wait a minute before requesting another email." : "Could not resend the email." },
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
  return (
    <AuthShell
      title="Check your inbox"
      description={
        email ? (
          <>
            We sent a verification link to <span className="font-medium text-foreground">{email}</span>. Click it to activate your account.
          </>
        ) : (
          "We sent you a verification link. Click it to activate your account."
        )
      }
      footer={
        <Link to="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      }
    >
      <div className="mb-6 flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
        <MailCheck className="size-6" aria-hidden />
      </div>
      {actionData?.sent && <FormAlert tone="success">A new verification email has been sent.</FormAlert>}
      {actionData?.error && <FormAlert>{actionData.error}</FormAlert>}
      <Form method="post" className="space-y-3" noValidate>
        <p className="text-[13px] text-muted-foreground">Didn't get it? Check spam, or resend the email.</p>
        <Field label="Email" error={errors.email}>
          {(p) => <Input {...p} name="email" type="email" defaultValue={email} required />}
        </Field>
        <Button type="submit" variant="outline" className="w-full" loading={submitting}>
          Resend verification email
        </Button>
      </Form>
    </AuthShell>
  );
}
