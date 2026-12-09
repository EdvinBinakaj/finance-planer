import { useState } from "react";
import { useFetcher, data } from "react-router";
import { Pencil, Plus, Tags, Trash2 } from "lucide-react";
import type { Route } from "./+types/categories";
import { getSupabase } from "~/lib/auth.server";
import { failDb, invalid, ok, str } from "~/lib/finance.server";
import { CategorySchema, parseForm } from "~/lib/validation";
import type { CategoryRow } from "~/lib/database.types";
import { useAppData } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select } from "~/components/ui/input";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { EmptyState } from "~/components/ui/empty-state";
import { CATEGORY_ICONS, CategoryBadge, ColorPicker } from "~/components/finance";
import { cn } from "~/components/ui/cn";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "settings.tabs.categories");

const UUID = /^[0-9a-f-]{36}$/i;

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));
  const id = str(form.get("id"));

  if (intent === "create" || intent === "update") {
    const parsed = parseForm(CategorySchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    if (intent === "create") {
      const { error } = await supabase.from("categories").insert(parsed.data);
      if (error) return failDb(error, intent);
      return ok("settings.categories.msg.created", { intent });
    }
    if (!UUID.test(id)) throw data("errors.notFound", { status: 400 });
    const { error } = await supabase.from("categories").update(parsed.data).eq("id", id);
    if (error) return failDb(error, intent);
    return ok("settings.categories.msg.updated", { intent });
  }
  if (intent === "delete") {
    if (!UUID.test(id)) throw data("errors.notFound", { status: 400 });
    const { error } = await supabase.rpc("delete_category", { p_category: id });
    if (error) return failDb(error, intent);
    return ok("settings.categories.msg.deleted", { intent });
  }
  throw data("errors.unknownAction", { status: 400 });
}

function CategoryDialog({ open, onClose, category, defaultType }: { open: boolean; onClose: () => void; category?: CategoryRow; defaultType: "income" | "expense" }) {
  const t = useT();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, onClose);
  const errors = fieldErrors(fetcher.data);
  const [icon, setIcon] = useState(category?.icon ?? "circle");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={category ? t("settings.categories.editTitle") : t("settings.categories.newTitle")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="category-form" loading={fetcher.state !== "idle"}>
            {category ? t("common.save") : t("common.create")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="category-form" method="post" className="grid gap-4" noValidate>
        <input type="hidden" name="intent" value={category ? "update" : "create"} />
        {category && <input type="hidden" name="id" value={category.id} />}
        <input type="hidden" name="icon" value={icon} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("common.name")} error={errors.name}>
            {(p) => <Input {...p} name="name" defaultValue={category?.name} required autoFocus />}
          </Field>
          <Field label={t("common.type")} error={errors.type}>
            {(p) => (
              <Select {...p} name="type" defaultValue={category?.type ?? defaultType}>
                <option value="expense">{t("txTypes.expense")}</option>
                <option value="income">{t("txTypes.income")}</option>
              </Select>
            )}
          </Field>
        </div>
        <ColorPicker name="color" defaultValue={category?.color} />
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-foreground/90">{t("settings.categories.icon")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(CATEGORY_ICONS).map(([key, Icon]) => (
              <button
                key={key}
                type="button"
                aria-label={key.replace("-", " ")}
                aria-pressed={icon === key}
                onClick={() => setIcon(key)}
                className={cn("flex size-8 items-center justify-center rounded-lg border transition", icon === key ? "border-primary bg-accent text-primary" : "border-border text-muted-foreground hover:bg-muted")}
              >
                <Icon className="size-4" />
              </button>
            ))}
          </div>
        </fieldset>
      </fetcher.Form>
    </Dialog>
  );
}

export default function Categories() {
  const t = useT();
  const { categories } = useAppData();
  const [editing, setEditing] = useState<{ category?: CategoryRow; type: "income" | "expense" } | null>(null);
  const [deleting, setDeleting] = useState<CategoryRow | null>(null);

  return (
    <>
      {(["expense", "income"] as const).map((type) => {
        const list = categories.filter((c) => c.type === type);
        return (
          <Card key={type}>
            <CardHeader
              title={type === "expense" ? t("settings.categories.expense") : t("settings.categories.income")}
              description={t("settings.categories.count", { count: list.length })}
              action={
                <Button size="sm" variant="outline" onClick={() => setEditing({ type })}>
                  <Plus /> {t("common.add")}
                </Button>
              }
            />
            <CardBody className="pt-3">
              {list.length === 0 ? (
                <EmptyState icon={Tags} title={t("settings.categories.empty")} description={t("settings.categories.emptyText")} className="py-6" />
              ) : (
                <ul className="divide-y divide-border">
                  {list.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                      <CategoryBadge category={c} />
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon-sm" aria-label={t("common.editItem", { name: c.name })} onClick={() => setEditing({ category: c, type })}>
                          <Pencil />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t("common.deleteItem", { name: c.name })} onClick={() => setDeleting(c)}>
                          <Trash2 />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        );
      })}
      {editing && <CategoryDialog key={editing.category?.id ?? "new"} open onClose={() => setEditing(null)} category={editing.category} defaultType={editing.type} />}
      <ConfirmAction
        open={!!deleting}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={t("settings.categories.deleteTitle", { name: deleting?.name ?? "" })}
        description={t("settings.categories.deleteText")}
        fields={{ intent: "delete", id: deleting?.id ?? "" }}
      />
    </>
  );
}
