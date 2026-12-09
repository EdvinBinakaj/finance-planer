import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { cn } from "./cn";
import { useTranslation } from "react-i18next";

type ToastKind = "success" | "error" | "info";
type ToastItem = { id: number; kind: ToastKind; message: string };
type ToastApi = { success: (m: string) => void; error: (m: string) => void; info: (m: string) => void };

const ToastContext = createContext<ToastApi | null>(null);
let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (kind: ToastKind, message: string) => {
      const id = ++seq;
      setItems((xs) => [...xs.slice(-3), { id, kind, message }]);
      window.setTimeout(() => dismiss(id), kind === "error" ? 6000 : 3500);
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(
    () => ({ success: (m) => push("success", m), error: (m) => push("error", m), info: (m) => push("info", m) }),
    [push],
  );
  const { t } = useTranslation();
  const icons = { success: CheckCircle2, error: AlertCircle, info: Info };
  const colors = { success: "text-success", error: "text-danger", info: "text-primary" };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite" role="status">
        {items.map((item) => {
          const Icon = icons[item.kind];
          return (
            <div key={item.id} className="pointer-events-auto flex animate-slide-up items-start gap-3 rounded-xl border border-border bg-popover px-4 py-3 text-sm shadow-lg">
              <Icon className={cn("mt-0.5 size-4 shrink-0", colors[item.kind])} aria-hidden />
              <p className="flex-1 text-foreground">{item.message}</p>
              <button type="button" onClick={() => dismiss(item.id)} className="text-muted-foreground hover:text-foreground" aria-label={t("common.dismissNotification")}>
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
