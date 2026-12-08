import { useState } from "react";
import { useFetcher, data, redirect } from "react-router";
import { Download, FileJson, Trash2 } from "lucide-react";
import type { Route } from "./+types/data";
import { getSupabase, getUser } from "~/lib/auth.server";
import { createAdminSupabaseClient } from "~/lib/supabase.admin.server";
import { fail, invalid, str } from "~/lib/finance.server";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { Button, buttonClass } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input } from "~/components/ui/input";
import { PasswordInput } from "~/components/auth/password-input";

export const meta: Route.MetaFunction = () => [{ title: "Data & account — Ledgerly" }];

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "delete-account") {
    const errors: Record<string, string[]> = {};
    if (str(form.get("confirm")).trim() !== "DELETE") errors.confirm = ["Type DELETE to confirm"];
    const password = str(form.get("password"));
    if (!password) errors.password = ["Enter your password"];
    if (Object.keys(errors).length) return invalid(errors, undefined, intent);

    const check = await supabase.auth.signInWithPassword({ email: user.email!, password });
    if (check.error) return invalid({ password: ["Password is incorrect"] }, undefined, intent);

    let admin;
    try {
      admin = createAdminSupabaseClient();
    } catch {
      return fail("Account deletion is not configured on this server. Please contact support.", 503, intent);
    }

    // 1. Remove all finance data as the user (RLS-scoped).
    const { error } = await supabase.rpc("delete_my_data", {});
    if (error) return fail("Could not delete your data. Nothing was removed from your sign-in account.", 500, intent);
    // 2. Remove avatar files.
    const { data: files } = await supabase.storage.from("avatars").list(user.id);
    if (files?.length) await supabase.storage.from("avatars").remove(files.map((f) => `${user.id}/${f.name}`));
    // 3. Privileged: delete profile and the auth user. The id comes from the verified session only.
    await admin.from("profiles").delete().eq("id", user.id);
    const del = await admin.auth.admin.deleteUser(user.id);
    if (del.error) return fail("Your data was deleted, but the sign-in account could not be removed. Please try again.", 500, intent);
    await supabase.auth.signOut({ scope: "local" });
    throw redirect("/login?notice=deleted");
  }
  throw data("Unknown action", { status: 400 });
}

const EXPORTS = [
  { href: "/settings/export.json", label: "Everything (JSON)", description: "All accounts, transactions, budgets, goals, debts, plans, assets, notes and settings.", icon: FileJson },
  { href: "/transactions/export.csv", label: "Transactions (CSV)", description: "All transactions, ready for Excel, Numbers or Google Sheets.", icon: Download },
  { href: "/reports/export.csv?report=monthly&range=last_12m", label: "Monthly report (CSV)", description: "Income, expenses and net result per month for the last 12 months.", icon: Download },
];

export default function DataSettings() {
  const { user } = useAppData();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const errors = fieldErrors(fetcher.data);

  return (
    <>
      <Card>
        <CardHeader title="Export your data" description="Download a copy of your data at any time." />
        <CardBody>
          <ul className="divide-y divide-border">
            {EXPORTS.map((e) => (
              <li key={e.href} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-start gap-3">
                  <e.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div>
                    <div className="text-[13px] font-medium">{e.label}</div>
                    <div className="text-xs text-muted-foreground">{e.description}</div>
                  </div>
                </div>
                <a href={e.href} download className={buttonClass("outline", "sm")}>
                  Download
                </a>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <Card className="border-[color-mix(in_srgb,var(--danger)_35%,var(--border))]">
        <CardHeader title="Delete account" description="Permanently delete your account and all of its data." />
        <CardBody>
          <p className="mb-4 max-w-prose text-[13px] text-muted-foreground">
            This removes every account, transaction, budget, goal, debt, plan, asset, note and your profile. It cannot be undone. Consider exporting your data first.
          </p>
          <Button variant="danger" onClick={() => setOpen(true)}>
            <Trash2 /> Delete my account
          </Button>
        </CardBody>
      </Card>

      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          setConfirm("");
        }}
        title="Delete your account?"
        description="This permanently deletes all your data. It cannot be undone."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="delete-account" variant="danger" disabled={confirm !== "DELETE"} loading={fetcher.state !== "idle"}>
              Delete permanently
            </Button>
          </>
        }
      >
        <fetcher.Form id="delete-account" method="post" className="grid gap-4" noValidate>
          <input type="hidden" name="intent" value="delete-account" />
          <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
          <Field label={<>Type <strong>DELETE</strong> to confirm</>} error={errors.confirm}>
            {(p) => <Input {...p} name="confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />}
          </Field>
          <Field label="Your password" error={errors.password}>
            {(p) => <PasswordInput {...p} name="password" autoComplete="current-password" />}
          </Field>
        </fetcher.Form>
      </Dialog>
    </>
  );
}
