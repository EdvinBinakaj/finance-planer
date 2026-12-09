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
import { useT } from "~/hooks/use-i18n";
import { Trans } from "react-i18next";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "settings.tabs.data");

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "delete-account") {
    const errors: Record<string, string[]> = {};
    if (str(form.get("confirm")).trim() !== "DELETE") errors.confirm = ["validation.typeDelete"];
    const password = str(form.get("password"));
    if (!password) errors.password = ["validation.passwordRequired"];
    if (Object.keys(errors).length) return invalid(errors, undefined, intent);

    const check = await supabase.auth.signInWithPassword({ email: user.email!, password });
    if (check.error) return invalid({ password: ["validation.currentPasswordWrong"] }, undefined, intent);

    let admin;
    try {
      admin = createAdminSupabaseClient();
    } catch {
      return fail("settings.data.msg.notConfigured", 503, intent);
    }

    // 1. Remove all finance data as the user (RLS-scoped).
    const { error } = await supabase.rpc("delete_my_data", {});
    if (error) return fail("settings.data.msg.deleteFailed", 500, intent);
    // 2. Remove avatar files.
    const { data: files } = await supabase.storage.from("avatars").list(user.id);
    if (files?.length) await supabase.storage.from("avatars").remove(files.map((f) => `${user.id}/${f.name}`));
    // 3. Privileged: delete profile and the auth user. The id comes from the verified session only.
    await admin.from("profiles").delete().eq("id", user.id);
    const del = await admin.auth.admin.deleteUser(user.id);
    if (del.error) return fail("settings.data.msg.authDeleteFailed", 500, intent);
    await supabase.auth.signOut({ scope: "local" });
    throw redirect("/login?notice=deleted");
  }
  throw data("errors.unknownAction", { status: 400 });
}

const EXPORTS = [
  { href: "/settings/export.json", key: "json" as const, icon: FileJson },
  { href: "/transactions/export.csv", key: "transactions" as const, icon: Download },
  { href: "/reports/export.csv?report=monthly&range=last_12m", key: "monthly" as const, icon: Download },
];

export default function DataSettings() {
  const t = useT();
  const { user } = useAppData();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const errors = fieldErrors(fetcher.data);

  return (
    <>
      <Card>
        <CardHeader title={t("settings.data.export")} description={t("settings.data.exportText")} />
        <CardBody>
          <ul className="divide-y divide-border">
            {EXPORTS.map((e) => (
              <li key={e.href} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-start gap-3">
                  <e.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div>
                    <div className="text-[13px] font-medium">{t(`settings.data.exports.${e.key}.label`)}</div>
                    <div className="text-xs text-muted-foreground">{t(`settings.data.exports.${e.key}.description`)}</div>
                  </div>
                </div>
                <a href={e.href} download className={buttonClass("outline", "sm")}>
                  {t("settings.data.download")}
                </a>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <Card className="border-[color-mix(in_srgb,var(--danger)_35%,var(--border))]">
        <CardHeader title={t("settings.data.delete")} description={t("settings.data.deleteText")} />
        <CardBody>
          <p className="mb-4 max-w-prose text-[13px] text-muted-foreground">
            {t("settings.data.deleteWarning")}
          </p>
          <Button variant="danger" onClick={() => setOpen(true)}>
            <Trash2 /> {t("settings.data.deleteMine")}
          </Button>
        </CardBody>
      </Card>

      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          setConfirm("");
        }}
        title={t("settings.data.confirmTitle")}
        description={t("settings.data.confirmText")}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form="delete-account" variant="danger" disabled={confirm !== "DELETE"} loading={fetcher.state !== "idle"}>
              {t("settings.data.deletePermanently")}
            </Button>
          </>
        }
      >
        <fetcher.Form id="delete-account" method="post" className="grid gap-4" noValidate>
          <input type="hidden" name="intent" value="delete-account" />
          <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
          <Field label={<Trans i18nKey="settings.data.typeDelete" components={{ strong: <strong /> }} />} error={errors.confirm}>
            {(p) => <Input {...p} name="confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />}
          </Field>
          <Field label={t("settings.data.yourPassword")} error={errors.password}>
            {(p) => <PasswordInput {...p} name="password" autoComplete="current-password" />}
          </Field>
        </fetcher.Form>
      </Dialog>
    </>
  );
}
