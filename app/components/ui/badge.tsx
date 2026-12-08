import type { ReactNode } from "react";
import { cn } from "./cn";

type Tone = "neutral" | "primary" | "success" | "danger" | "warning";
const tones: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  primary: "bg-accent text-accent-foreground",
  success: "bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-success",
  danger: "bg-[color-mix(in_srgb,var(--danger)_14%,transparent)] text-danger",
  warning: "bg-[color-mix(in_srgb,var(--warning)_16%,transparent)] text-warning",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-4", tones[tone], className)}>
      {children}
    </span>
  );
}
