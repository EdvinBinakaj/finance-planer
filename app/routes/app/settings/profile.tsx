import { useRef, useState } from "react";
import { useFetcher, data } from "react-router";
import { Camera, Trash2 } from "lucide-react";
import type { Route } from "./+types/profile";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, invalid, ok, str } from "~/lib/finance.server";
import { parseForm, ProfileSchema } from "~/lib/validation";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Field, Input } from "~/components/ui/input";
import { Avatar } from "~/components/layout/header";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "settings.tabs.profile");

const AVATAR_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

export async function loader({ context }: Route.LoaderArgs) {
  const user = getUser(context);
  return { createdAt: user.created_at.slice(0, 10), lastSignIn: user.last_sign_in_at?.slice(0, 10) ?? null, emailConfirmed: !!user.email_confirmed_at };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));

  if (intent === "profile") {
    const parsed = parseForm(ProfileSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const { error } = await supabase.from("profiles").update({ full_name: parsed.data.full_name }).eq("id", user.id);
    if (error) return failDb(error, intent);
    await supabase.auth.updateUser({ data: { full_name: parsed.data.full_name } });
    return ok("settings.profile.msg.updated", { intent });
  }

  if (intent === "avatar") {
    const file = form.get("avatar");
    if (!(file instanceof File) || file.size === 0) return fail("settings.profile.msg.chooseImage", 400, intent);
    const ext = AVATAR_TYPES[file.type];
    if (!ext) return fail("settings.profile.msg.badType", 400, intent);
    if (file.size > 2 * 1024 * 1024) return fail("settings.profile.msg.tooLarge", 400, intent);
    // Path is always derived from the session user id (storage RLS enforces it too).
    const path = `${user.id}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false });
    if (error) return fail("settings.profile.msg.uploadFailed", 400, intent);
    const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
    const { data: old } = await supabase.storage.from("avatars").list(user.id);
    const stale = (old ?? []).map((o) => `${user.id}/${o.name}`).filter((p) => p !== path);
    if (stale.length) await supabase.storage.from("avatars").remove(stale);
    const { error: pErr } = await supabase.from("profiles").update({ avatar_url: pub.publicUrl }).eq("id", user.id);
    if (pErr) return failDb(pErr, intent);
    return ok("settings.profile.msg.avatarUpdated", { intent });
  }

  if (intent === "remove-avatar") {
    const { data: old } = await supabase.storage.from("avatars").list(user.id);
    if (old?.length) await supabase.storage.from("avatars").remove(old.map((o) => `${user.id}/${o.name}`));
    const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", user.id);
    if (error) return failDb(error, intent);
    return ok("settings.profile.msg.avatarRemoved", { intent });
  }
  throw data("errors.unknownAction", { status: 400 });
}

export default function ProfileSettings({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { profile, user } = useAppData();
  const { date } = useFormat();
  const fetcher = useFetcher();
  const avatarFetcher = useFetcher();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useFetcherToast(fetcher);
  useFetcherToast(avatarFetcher, () => setPreview(null));
  const errors = fieldErrors(fetcher.data);

  return (
    <>
      <Card>
        <CardHeader title={t("settings.tabs.profile")} description={t("settings.profile.description")} />
        <CardBody className="space-y-6">
          <div className="flex items-center gap-4">
            {preview ? <img src={preview} alt="" className="size-16 rounded-full object-cover" /> : <Avatar name={profile.full_name} email={user.email} url={profile.avatar_url} size={64} />}
            <avatarFetcher.Form method="post" encType="multipart/form-data" className="flex flex-wrap gap-2">
              <input type="hidden" name="intent" value="avatar" />
              <input
                ref={fileRef}
                type="file"
                name="avatar"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                aria-label={t("settings.profile.chooseAvatar")}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setPreview(URL.createObjectURL(f));
                  avatarFetcher.submit(e.currentTarget.form, { method: "post", encType: "multipart/form-data" });
                }}
              />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} loading={avatarFetcher.state !== "idle"}>
                <Camera /> {t("settings.profile.changeAvatar")}
              </Button>
              {profile.avatar_url && (
                <Button variant="ghost" size="sm" onClick={() => avatarFetcher.submit({ intent: "remove-avatar" }, { method: "post" })}>
                  <Trash2 /> {t("common.remove")}
                </Button>
              )}
            </avatarFetcher.Form>
          </div>
          <fetcher.Form method="post" className="grid max-w-lg gap-4" noValidate>
            <input type="hidden" name="intent" value="profile" />
            <Field label={t("auth.fullName")} error={errors.full_name}>
              {(p) => <Input {...p} name="full_name" defaultValue={profile.full_name ?? ""} autoComplete="name" />}
            </Field>
            <Field label={t("auth.email")} hint={t("settings.profile.emailHint")}>
              {(p) => <Input {...p} value={user.email} readOnly disabled />}
            </Field>
            <div>
              <Button type="submit" loading={fetcher.state !== "idle"}>
                {t("settings.profile.save")}
              </Button>
            </div>
          </fetcher.Form>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("settings.profile.accountInfo")} />
        <CardBody>
          <dl className="grid gap-4 text-[13px] sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">{t("settings.profile.memberSince")}</dt>
              <dd className="font-medium">{date(loaderData.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("settings.profile.lastSignIn")}</dt>
              <dd className="font-medium">{date(loaderData.lastSignIn)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("settings.profile.emailStatus")}</dt>
              <dd className="font-medium">{loaderData.emailConfirmed ? t("settings.profile.verified") : t("settings.profile.notVerified")}</dd>
            </div>
          </dl>
        </CardBody>
      </Card>
    </>
  );
}
