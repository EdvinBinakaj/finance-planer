import { useRef, useState } from "react";
import { Form, useFetcher, useSubmit, data } from "react-router";
import { NotebookPen, Pencil, Pin, PinOff, Plus, Search, Trash2 } from "lucide-react";
import type { Route } from "./+types/notes";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { NOTE_COLORS, NoteSchema, parseForm, uuid } from "~/lib/validation";
import type { FinancialNoteRow } from "~/lib/database.types";
import { useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Textarea } from "~/components/ui/input";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { cn } from "~/components/ui/cn";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.notes");

const NOTE_STYLE: Record<(typeof NOTE_COLORS)[number], { swatch: string; tint: string }> = {
  default: { swatch: "var(--muted-foreground)", tint: "transparent" },
  blue: { swatch: "#3b82f6", tint: "#3b82f6" },
  emerald: { swatch: "#10b981", tint: "#10b981" },
  amber: { swatch: "#f59e0b", tint: "#f59e0b" },
  rose: { swatch: "#f43f5e", tint: "#f43f5e" },
  violet: { swatch: "#8b5cf6", tint: "#8b5cf6" },
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 100);
  let query = getSupabase(context).from("financial_notes").select("*").order("is_pinned", { ascending: false }).order("updated_at", { ascending: false });
  const term = q.replace(/[,()*%\\:"]/g, " ").trim();
  if (term) query = query.or(`title.ilike.*${term}*,content.ilike.*${term}*`);
  const { data: notes, error } = await query;
  if (error) loaderError(error, "notes");
  return { notes: notes ?? [], q };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));
  if (intent === "create" || intent === "update") {
    const parsed = parseForm(NoteSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    if (intent === "create") {
      const { error } = await supabase.from("financial_notes").insert({ ...parsed.data, user_id: user.id });
      if (error) return failDb(error, intent);
      return ok("notes.msg.created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("financial_notes").update(parsed.data).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("notes.msg.saved", { intent });
  }
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return fail("errors.notFound");
  if (intent === "pin") {
    const { error } = await supabase.from("financial_notes").update({ is_pinned: str(form.get("pinned")) === "true" }).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok(undefined, { intent });
  }
  if (intent === "delete") {
    const { error } = await supabase.from("financial_notes").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("notes.msg.deleted", { intent });
  }
  throw data("errors.unknownAction", { status: 400 });
}

function NoteDialog({ open, onClose, note }: { open: boolean; onClose: () => void; note?: FinancialNoteRow | null }) {
  const t = useT();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const editing = !!note;
  const [pinned, setPinned] = useState(note?.is_pinned ?? false);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? t("notes.editTitle") : t("notes.new")}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={() => setPinned((p) => !p)} aria-pressed={pinned}>
            {pinned ? <PinOff /> : <Pin />} {pinned ? t("notes.unpin") : t("notes.pin")}
          </Button>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="note-form" loading={fetcher.state !== "idle"}>
            {editing ? t("common.save") : t("notes.create")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="note-form" method="post" className="grid gap-4" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={note.id} />}
        <input type="hidden" name="is_pinned" value={String(pinned)} />
        <Field label={t("common.title")} error={errors.title}>
          {(p) => <Input {...p} name="title" defaultValue={note?.title} placeholder={t("notes.titlePlaceholder")} autoFocus />}
        </Field>
        <Field label={t("notes.content")} error={errors.content}>
          {(p) => <Textarea {...p} name="content" rows={10} defaultValue={note?.content ?? ""} placeholder={t("notes.contentPlaceholder")} />}
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">{t("common.color")}</legend>
          <div className="flex gap-2">
            {NOTE_COLORS.map((c) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name="color" value={c} defaultChecked={(note?.color ?? "default") === c} className="peer sr-only" />
                <span
                  className="block size-6 rounded-full border border-border ring-offset-2 ring-offset-[var(--popover)] peer-checked:ring-2 peer-checked:ring-[var(--ring)] peer-focus-visible:ring-2"
                  style={{ background: c === "default" ? "var(--card)" : NOTE_STYLE[c].swatch }}
                />
                <span className="sr-only">{t(`notes.colors.${c}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </fetcher.Form>
    </Dialog>
  );
}

function NoteCard({ note, onEdit }: { note: FinancialNoteRow; onEdit: () => void }) {
  const t = useT();
  const { date } = useFormat();
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const pinned = fetcher.formData ? fetcher.formData.get("pinned") === "true" : note.is_pinned;
  const style = NOTE_STYLE[(note.color as (typeof NOTE_COLORS)[number]) ?? "default"] ?? NOTE_STYLE.default;
  return (
    <article
      className="card-surface group flex flex-col gap-3 p-5"
      style={note.color && note.color !== "default" ? { background: `color-mix(in srgb, ${style.tint} 7%, var(--card))`, borderColor: `color-mix(in srgb, ${style.tint} 28%, var(--border))` } : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={onEdit} className="text-left">
          <h3 className="text-sm font-semibold">{note.title}</h3>
        </button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={pinned ? t("notes.unpinNamed", { name: note.title }) : t("notes.pinNamed", { name: note.title })}
          onClick={() => fetcher.submit({ intent: "pin", id: note.id, pinned: String(!pinned) }, { method: "post" })}
          className={pinned ? "text-primary" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}
        >
          <Pin className={pinned ? "fill-current" : undefined} />
        </Button>
      </div>
      {note.content && <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/80">{note.content}</p>}
      <div className="mt-auto flex items-center justify-between pt-2 text-xs text-muted-foreground">
        <span>{t("notes.edited", { date: date(note.updated_at.slice(0, 10)) })}</span>
        <span className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Button size="icon-sm" variant="ghost" aria-label={t("common.editItem", { name: note.title })} onClick={onEdit}>
            <Pencil />
          </Button>
          <ConfirmAction
            title={t("notes.deleteTitle")}
            description={t("notes.deleteText", { name: note.title })}
            fields={{ intent: "delete", id: note.id }}
            trigger={(open) => (
              <Button size="icon-sm" variant="ghost" aria-label={t("common.deleteItem", { name: note.title })} onClick={open}>
                <Trash2 />
              </Button>
            )}
          />
        </span>
      </div>
    </article>
  );
}

export default function Notes({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { notes, q } = loaderData;
  const submit = useSubmit();
  const timer = useRef<number | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<FinancialNoteRow | null>(null);
  const pinned = notes.filter((n) => n.is_pinned);
  const others = notes.filter((n) => !n.is_pinned);
  return (
    <>
      <PageHeader
        title={t("nav.notes")}
        description={t("notes.description")}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> {t("notes.new")}
          </Button>
        }
      />
      <Form method="get" role="search" className="relative mb-5 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          name="q"
          type="search"
          defaultValue={q}
          placeholder={t("notes.searchPlaceholder")}
          aria-label={t("notes.search")}
          className="pl-9"
          onChange={(e) => {
            const form = e.currentTarget.form;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => form && submit(form, { replace: true, preventScrollReset: true }), 250);
          }}
        />
      </Form>
      {notes.length === 0 ? (
        <Card>
          <EmptyState
            icon={NotebookPen}
            title={q ? t("notes.noMatches") : t("notes.empty")}
            description={q ? t("notes.tryOther") : t("notes.emptyText")}
            action={
              !q && (
                <Button onClick={() => setCreating(true)}>
                  <Plus /> {t("notes.new")}
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {pinned.length > 0 && (
            <section>
              <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Pin className="size-3.5" /> {t("notes.pinned")}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {pinned.map((n) => (
                  <NoteCard key={n.id} note={n} onEdit={() => setEditing(n)} />
                ))}
              </div>
            </section>
          )}
          {others.length > 0 && (
            <section>
              {pinned.length > 0 && <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("notes.others")}</h2>}
              <div className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3")}>
                {others.map((n) => (
                  <NoteCard key={n.id} note={n} onEdit={() => setEditing(n)} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      <NoteDialog key={`new-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <NoteDialog key={editing?.id ?? "edit"} open={!!editing} onClose={() => setEditing(null)} note={editing} />
    </>
  );
}
