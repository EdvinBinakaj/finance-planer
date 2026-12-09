import { useEffect, useRef } from "react";
import type { FetcherWithComponents } from "react-router";
import { useToast } from "~/components/ui/toast";
import { useMsg } from "./use-i18n";

type Result =
  | { ok?: boolean; message?: string; error?: string; params?: Record<string, string | number>; errors?: Record<string, string[] | undefined> }
  | undefined;

/**
 * Shows a toast when a fetcher submission completes and runs onSuccess.
 * Field errors are left to the form; only top-level errors are toasted.
 */
export function useFetcherToast(fetcher: FetcherWithComponents<unknown>, onSuccess?: (data: Result) => void) {
  const toast = useToast();
  const msg = useMsg();
  const busy = useRef(false);
  const cb = useRef(onSuccess);
  cb.current = onSuccess;
  useEffect(() => {
    if (fetcher.state !== "idle") {
      busy.current = true;
      return;
    }
    if (!busy.current) return;
    busy.current = false;
    const d = fetcher.data as Result;
    if (!d) return;
    if (d.ok) {
      if (d.message) toast.success(msg(d.message, d.params));
      cb.current?.(d);
    } else if (d.error) toast.error(msg(d.error, d.params));
    else if (d.errors && !Object.keys(d.errors).length) toast.error(msg("errors.checkForm"));
  }, [fetcher.state, fetcher.data, toast, msg]);
}

export function fieldErrors(data: unknown): Record<string, string[] | undefined> {
  const d = data as Result;
  return d && !d.ok && d.errors ? d.errors : {};
}
