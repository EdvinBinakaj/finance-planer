import { cn } from "./ui/cn";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("flex size-8 items-center justify-center rounded-[10px] bg-primary text-primary-foreground shadow-sm", className)} aria-hidden>
      <svg viewBox="0 0 32 32" className="size-[18px]">
        <path d="M7 22 13.5 14l5 4.5L25 10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark />
      {!collapsed && <span className="text-[15px] font-semibold tracking-tight text-foreground">Ledgerly</span>}
    </span>
  );
}
