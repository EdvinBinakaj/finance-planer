import { Link, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonClass } from "./button";
import { cn } from "./cn";

export function Pagination({ page, pageSize, total }: { page: number; pageSize: number; total: number }) {
  const [params] = useSearchParams();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    return `?${next.toString()}`;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="flex items-center justify-between gap-4 px-1 py-3 text-[13px] text-muted-foreground" aria-label="Pagination">
      <span className="tabular">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-1">
        <Link
          to={href(page - 1)}
          aria-disabled={page <= 1}
          className={cn(buttonClass("outline", "sm"), page <= 1 && "pointer-events-none opacity-40")}
          preventScrollReset
        >
          <ChevronLeft /> Prev
        </Link>
        <span className="tabular px-2">
          {page} / {pages}
        </span>
        <Link
          to={href(page + 1)}
          aria-disabled={page >= pages}
          className={cn(buttonClass("outline", "sm"), page >= pages && "pointer-events-none opacity-40")}
          preventScrollReset
        >
          Next <ChevronRight />
        </Link>
      </div>
    </nav>
  );
}
