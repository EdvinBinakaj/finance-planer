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

export const meta: Route.MetaFunction = () => [{ title: "Financial notes — Ledgerly" }];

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
      return ok("Note created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("Invalid note");
    const { error } = await supabase.from("financial_notes").update(parsed.data).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Note saved", { intent });
  }
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return fail("Invalid note");
  if (intent === "pin") {
    const { error } = await supabase.from("financial_notes").update({ is_pinned: str(form.get("pinned")) === "true" }).eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok(undefined, { intent });
  }
  if (intent === "delete") {
    const { error } = await supabase.from("financial_notes").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("Note deleted", { intent });
  }
  throw data("Unknown action", { status: 400 });
}

function NoteDialog({ open, onClose, note }: { open: boolean; onClose: () => void; note?: FinancialNoteRow | null }) {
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
      title={editing ? "Edit note" : "New note"}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={() => setPinned((p) => !p)} aria-pressed={pinned}>
            {pinned ? <PinOff /> : <Pin />} {pinned ? "Unpin" : "Pin note"}
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="note-form" loading={fetcher.state !== "idle"}>
            {editing ? "Save" : "Create note"}
          </Button>
        </>
      }
    >
      <fetcher.Form id="note-form" method="post" className="grid gap-4" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={note.id} />}
        <input type="hidden" name="is_pinned" value={String(pinned)} />
        <Field label="Title" error={errors.title}>
          {(p) => <Input {...p} name="title" defaultValue={note?.title} placeholder="e.g. Tax deductions 2026" autoFocus />}
        </Field>
        <Field label="Content" error={errors.content}>
          {(p) => <Textarea {...p} name="content" rows={10} defaultValue={note?.content ?? ""} placeholder="Write anything…" />}
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Color</legend>
          <div className="flex gap-2">
            {NOTE_COLORS.map((c) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name="color" value={c} defaultChecked={(note?.color ?? "default") === c} className="peer sr-only" />
                <span
                  className="block size-6 rounded-full border border-border ring-offset-2 ring-offset-[var(--popover)] peer-checked:ring-2 peer-checked:ring-[var(--ring)] peer-focus-visible:ring-2"
                  style={{ background: c === "default" ? "var(--card)" : NOTE_STYLE[c].swatch }}
                />
                <span className="sr-only">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </fetcher.Form>
    </Dialog>
  );
}

function NoteCard({ note, onEdit }: { note: FinancialNoteRow; onEdit: () => void }) {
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
          aria-label={pinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
          onClick={() => fetcher.submit({ intent: "pin", id: note.id, pinned: String(!pinned) }, { method: "post" })}
          className={pinned ? "text-primary" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}
        >
          <Pin className={pinned ? "fill-current" : undefined} />
        </Button>
      </div>
      {note.content && <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/80">{note.content}</p>}
      <div className="mt-auto flex items-center justify-between pt-2 text-xs text-muted-foreground">
        <span>Edited {date(note.updated_at.slice(0, 10))}</span>
        <span className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${note.title}`} onClick={onEdit}>
            <Pencil />
          </Button>
          <ConfirmAction
            title="Delete note?"
            description={`"${note.title}" will be permanently deleted.`}
            fields={{ intent: "delete", id: note.id }}
            trigger={(open) => (
              <Button size="icon-sm" variant="ghost" aria-label={`Delete ${note.title}`} onClick={open}>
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
        title="Financial notes"
        description="Ideas, reminders and decisions about your money."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New note
          </Button>
        }
      />
      <Form method="get" role="search" className="relative mb-5 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Search notes…"
          aria-label="Search notes"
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
            title={q ? "No notes match your search" : "No notes yet"}
            description={q ? "Try a different search term." : "Capture thoughts about taxes, big purchases, or financial decisions."}
            action={
              !q && (
                <Button onClick={() => setCreating(true)}>
                  <Plus /> New note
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
                <Pin className="size-3.5" /> Pinned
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
              {pinned.length > 0 && <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Other notes</h2>}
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
