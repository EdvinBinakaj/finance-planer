import {
  ArrowLeftRight,
  BarChart3,
  Gem,
  Landmark,
  LayoutDashboard,
  LineChart,
  NotebookPen,
  PiggyBank,
  Repeat,
  Settings,
  Target,
  Wallet,
  CreditCard,
  type LucideIcon,
} from "lucide-react";

/** Labels are translation keys under "nav". */
export type NavKey = "dashboard" | "transactions" | "accounts" | "budgets" | "recurring" | "savings" | "debts" | "planning" | "assets" | "netWorth" | "reports" | "notes" | "settings";
export type NavItem = { to: string; label: NavKey; icon: LucideIcon; end?: boolean };

export const NAV_SECTIONS: { label?: "plan" | "wealth"; items: NavItem[] }[] = [
  {
    items: [
      { to: "/", label: "dashboard", icon: LayoutDashboard, end: true },
      { to: "/transactions", label: "transactions", icon: ArrowLeftRight },
      { to: "/accounts", label: "accounts", icon: Wallet },
    ],
  },
  {
    label: "plan",
    items: [
      { to: "/budgets", label: "budgets", icon: Target },
      { to: "/recurring", label: "recurring", icon: Repeat },
      { to: "/savings", label: "savings", icon: PiggyBank },
      { to: "/debts", label: "debts", icon: CreditCard },
      { to: "/planning", label: "planning", icon: LineChart },
    ],
  },
  {
    label: "wealth",
    items: [
      { to: "/assets", label: "assets", icon: Gem },
      { to: "/net-worth", label: "netWorth", icon: Landmark },
      { to: "/reports", label: "reports", icon: BarChart3 },
      { to: "/notes", label: "notes", icon: NotebookPen },
    ],
  },
  { items: [{ to: "/settings", label: "settings", icon: Settings }] },
];
