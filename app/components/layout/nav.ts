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

export type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };

export const NAV_SECTIONS: { label?: string; items: NavItem[] }[] = [
  {
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
      { to: "/transactions", label: "Transactions", icon: ArrowLeftRight },
      { to: "/accounts", label: "Accounts", icon: Wallet },
    ],
  },
  {
    label: "Plan",
    items: [
      { to: "/budgets", label: "Budgets", icon: Target },
      { to: "/recurring", label: "Recurring Payments", icon: Repeat },
      { to: "/savings", label: "Savings Goals", icon: PiggyBank },
      { to: "/debts", label: "Debts & Loans", icon: CreditCard },
      { to: "/planning", label: "Financial Planning", icon: LineChart },
    ],
  },
  {
    label: "Wealth",
    items: [
      { to: "/assets", label: "Assets", icon: Gem },
      { to: "/net-worth", label: "Net Worth", icon: Landmark },
      { to: "/reports", label: "Reports & Analytics", icon: BarChart3 },
      { to: "/notes", label: "Financial Notes", icon: NotebookPen },
    ],
  },
  { items: [{ to: "/settings", label: "Settings", icon: Settings }] },
];
