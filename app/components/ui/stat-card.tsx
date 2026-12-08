import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "./cn";

export function StatCard({
  label,
  value,
  icon: Icon,
  change,
  changeLabel,
  invertChange,
  footer,
  className,
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  change?: number | null;
  changeLabel?: string;
  /** For expenses: an increase is bad. */
  invertChange?: boolean;
  footer?: ReactNode;
  className?: string;
}) {
  const good = change == null ? null : invertChange ? change <= 0 : change >= 0;
  return (
    <div className={cn("card-surface flex flex-col gap-3 p-5", className)}>
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        {Icon && (
          <span className="flex size-7 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Icon className="size-3.5" aria-hidden />
          </span>
        )}
      </div>
      <div className="tabular text-[22px] font-semibold tracking-tight text-foreground">{value}</div>
      {(change != null || footer) && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {change != null && Number.isFinite(change) && (
            <span className={cn("inline-flex items-center gap-0.5 font-medium", good ? "text-success" : "text-danger")}>
              {change >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
              {Math.abs(change).toFixed(1)}%
            </span>
          )}
          {changeLabel && <span>{changeLabel}</span>}
          {footer}
        </div>
      )}
    </div>
  );
}
