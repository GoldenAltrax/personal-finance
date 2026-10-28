/** The app's sections. Plain data, so server and client components can both import it. */
import {
  ArrowLeftRight,
  ArrowUpDown,
  History,
  Lightbulb,
  LayoutDashboard,
  PiggyBank,
  Repeat,
  Settings,
  Target,
  type LucideIcon,
} from "lucide-react";

type NavItem = { href: string; label: string; icon: LucideIcon; description: string; phone?: boolean };

/** Every section. `phone` ones get their own tab on small screens; the rest live under More. */
export const NAV: NavItem[] = [
  {
    href: "/",
    label: "Dashboard",
    icon: LayoutDashboard,
    description: "This month at a glance",
    phone: true,
  },
  {
    href: "/transactions",
    label: "Transactions",
    icon: ArrowLeftRight,
    description: "Add, search and edit",
    phone: true,
  },
  {
    href: "/budgets",
    label: "Budgets",
    icon: PiggyBank,
    description: "Monthly limits per category",
    phone: true,
  },
  {
    href: "/savings",
    label: "Savings",
    icon: Target,
    description: "Goals and net worth",
    phone: true,
  },
  { href: "/insights", label: "Insights", icon: Lightbulb, description: "Trends, warnings and good news" },
  { href: "/recurring", label: "Recurring", icon: Repeat, description: "Bills, income and subscriptions" },
  { href: "/history", label: "History", icon: History, description: "Past months and yearly summaries" },
  {
    href: "/data",
    label: "Import & export",
    icon: ArrowUpDown,
    description: "Bank CSVs in, CSV and JSON out",
  },
  { href: "/settings", label: "Settings", icon: Settings, description: "Categories, rates and sessions" },
];

export const MORE_NAV = NAV.filter((n) => !n.phone);
