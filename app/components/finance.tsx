import type { ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Briefcase,
  Car,
  Circle,
  CreditCard,
  Film,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  LineChart,
  PiggyBank,
  Plane,
  PlusCircle,
  Repeat,
  Shield,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { AccountType, CategoryRow } from "~/lib/database.types";
import { cn } from "./ui/cn";
import { useTranslation } from "react-i18next";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  briefcase: Briefcase,
  laptop: Laptop,
  "trending-up": TrendingUp,
  "plus-circle": PlusCircle,
  home: Home,
  "shopping-cart": ShoppingCart,
  utensils: Utensils,
  car: Car,
  zap: Zap,
  "heart-pulse": HeartPulse,
  film: Film,
  "shopping-bag": ShoppingBag,
  repeat: Repeat,
  "graduation-cap": GraduationCap,
  plane: Plane,
  shield: Shield,
  landmark: Landmark,
  circle: Circle,
  wallet: Wallet,
  "piggy-bank": PiggyBank,
};

export const ACCOUNT_TYPE_META: Record<AccountType, { label: string; icon: LucideIcon }> = {
  checking: { label: "Checking", icon: Wallet },
  savings: { label: "Savings", icon: PiggyBank },
  cash: { label: "Cash", icon: Banknote },
  credit_card: { label: "Credit Card", icon: CreditCard },
  investment: { label: "Investment", icon: LineChart },
  other: { label: "Other", icon: Landmark },
};

export const SWATCHES = ["#2563eb", "#7c3aed", "#db2777", "#e11d48", "#ea580c", "#d97706", "#16a34a", "#059669", "#0891b2", "#475569"];

function Uncategorized() {
  const { t } = useTranslation();
  return <span className="text-[13px] text-muted-foreground">{t("common.uncategorized")}</span>;
}

export function CategoryBadge({ category }: { category?: Pick<CategoryRow, "name" | "color" | "icon"> | null }) {
  if (!category) return <Uncategorized />;
  const Icon = CATEGORY_ICONS[category.icon ?? ""] ?? Circle;
  const color = category.color ?? "#94a3b8";
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground/90">
      <span
        className="flex size-5 items-center justify-center rounded-md"
        style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
        aria-hidden
      >
        <Icon className="size-3" />
      </span>
      {category.name}
    </span>
  );
}

export function TxTypeIcon({ type }: { type: "income" | "expense" | "transfer" }) {
  const map = {
    income: { Icon: ArrowDownLeft, cls: "text-success bg-[color-mix(in_srgb,var(--success)_12%,transparent)]" },
    expense: { Icon: ArrowUpRight, cls: "text-foreground/70 bg-muted" },
    transfer: { Icon: ArrowLeftRight, cls: "text-primary bg-accent" },
  }[type];
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", map.cls)} aria-hidden>
      <map.Icon className="size-4" />
    </span>
  );
}

export function Amount({
  children,
  type,
  className,
}: {
  children: ReactNode;
  type?: "income" | "expense" | "transfer" | "neutral" | "negative";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "tabular font-medium",
        type === "income" && "text-success",
        type === "negative" && "text-danger",
        type === "transfer" && "text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function ColorPicker({ name, defaultValue, label }: { name: string; defaultValue?: string | null; label?: string }) {
  const { t } = useTranslation();
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium text-foreground/90">{label ?? t("common.color")}</legend>
      <div className="flex flex-wrap gap-2">
        {SWATCHES.map((c, i) => (
          <label key={c} className="relative cursor-pointer">
            <input type="radio" name={name} value={c} defaultChecked={defaultValue ? defaultValue === c : i === 0} className="peer sr-only" />
            <span
              className="block size-6 rounded-full ring-offset-2 ring-offset-[var(--popover)] transition peer-checked:ring-2 peer-focus-visible:ring-2"
              style={{ background: c, ["--tw-ring-color" as string]: c }}
            />
            <span className="sr-only">{c}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
