import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFetcher } from "react-router";
import { AlertTriangle } from "lucide-react";
import { Dialog } from "./dialog";
import { Button } from "./button";
import { useToast } from "./toast";

/**
 * Destructive action guarded by a confirmation dialog. Submits `fields`
 * to `action` with a fetcher and closes on success.
 */
export function ConfirmAction({
  trigger,
  title,
  description,
  confirmLabel = "Delete",
  action,
  fields,
  successMessage,
  tone = "danger",
  onDone,
  open: controlledOpen,
  onOpenChange,
}: {
  /** Uncontrolled usage: render the trigger. Controlled usage: pass open/onOpenChange. */
  trigger?: (open: () => void) => ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  action?: string;
  fields: Record<string, string>;
  successMessage?: string;
  tone?: "danger" | "primary";
  onDone?: () => void;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = (v: boolean) => (onOpenChange ? onOpenChange(v) : setInnerOpen(v));
  const fetcher = useFetcher<{ ok?: boolean; error?: string; message?: string }>();
  const toast = useToast();
  const wasSubmitting = useRef(false);

  useEffect(() => {
    if (fetcher.state !== "idle") {
      wasSubmitting.current = true;
      return;
    }
    if (!wasSubmitting.current) return;
    wasSubmitting.current = false;
    if (fetcher.data?.error) toast.error(fetcher.data.error);
    else {
      if (successMessage || fetcher.data?.message) toast.success(fetcher.data?.message ?? successMessage!);
      setOpen(false);
      onDone?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  return (
    <>
      {trigger?.(() => setOpen(true))}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant={tone === "danger" ? "danger" : "primary"}
              loading={fetcher.state !== "idle"}
              onClick={() => fetcher.submit(fields, { method: "post", action })}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <div className="flex gap-3">
          {tone === "danger" && (
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] text-danger">
              <AlertTriangle className="size-4" />
            </div>
          )}
          <div className="text-sm text-muted-foreground">{description}</div>
        </div>
      </Dialog>
    </>
  );
}
