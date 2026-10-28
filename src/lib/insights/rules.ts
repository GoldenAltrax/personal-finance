/**
 * Insight rules. Each one looks at already-aggregated numbers (base currency,
 * minor units) and returns zero or more plain-language observations. Pure, so
 * every rule is tested on its own; lib/insights/insights.ts gathers the data.
 */
import type { Currency } from "@/db/enums";
import type { BudgetReport } from "@/lib/budgets/budgets";
import { formatDay } from "@/lib/format";
import type { GoalView } from "@/lib/goals/goals";
import { formatMoney } from "@/lib/money";
import { formatYm } from "@/lib/months";

export type Tone = "alert" | "warn" | "good" | "info";

export interface Insight {
  /** Stable key, e.g. "over-budget:12". */
  id: string;
  tone: Tone;
  title: string;
  detail?: string;
  href?: string;
  /** Size of the effect in base minor units, for ordering within a tone. */
  weight: number;
}

export interface Category {
  id: number;
  name: string;
}

export interface InsightData {
  today: string;
  base: Currency;
  /** Current month (YYYY-MM) and the complete months before it, oldest first. */
  currentYm: string;
  previous: string[];
  /** Spending per month per category, base currency. */
  spend: Map<string, Map<number, number>>;
  income: Map<string, number>;
  categories: Map<number, Category>;
  /** This month's expenses, base currency. */
  thisMonth: {
    id: number;
    date: string;
    categoryId: number;
    amount: number;
    note: string | null;
    recurring: boolean;
  }[];
  /** What each category usually spends after today's day of the month (average of the last three months). */
  usualRestOfMonth: Map<number, number>;
  /** Individual expense amounts per category over the previous six months. */
  history: Map<number, number[]>;
  /** Spending per weekday (0 = Sunday) over the last 13 weeks. */
  weekdays: number[];
  /** Share of the last 30 days' spending in a catch-all "Other" category. */
  other: { categoryId: number; share: number; amount: number } | null;
  budget: BudgetReport;
  goals: GoalView[];
  overdueBills: { name: string; date: string }[];
  subscriptionsMonthly: number | null;
}

// Averages and medians aren't whole paise; round before showing them.
const money = (d: InsightData, minor: number) => formatMoney(Math.round(minor), d.base, { whole: true });
const pct = (r: number) => `${Math.round(r * 100)}%`;
const total = (m: Map<number, number> | undefined) => [...(m?.values() ?? [])].reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const txnHref = (ym: string, categoryId?: number) =>
  `/transactions?${new URLSearchParams({ month: ym, ...(categoryId ? { category: String(categoryId) } : {}) })}`;

/** Smallest change worth mentioning: 2% of a typical month's spending, and at least ₹500 / $10. */
export function minChange(d: InsightData): number {
  const typical = avg(d.previous.slice(-3).map((m) => total(d.spend.get(m))));
  return Math.max(typical * 0.02, d.base === "INR" ? 500_00 : 10_00);
}

/** Categories already over their budget this month. */
export function overBudget(d: InsightData): Insight[] {
  return d.budget.lines
    .filter((l) => l.state === "over")
    .map((l) => {
      const fmt = (minor: number) => formatMoney(minor, l.currency, { whole: true });
      return {
        id: `over-budget:${l.category.id}`,
        tone: "alert" as const,
        title: `${l.category.name} is ${fmt(-l.remaining)} over budget`,
        detail: `${fmt(l.spent)} spent of ${fmt(l.budget)} this month.`,
        href: txnHref(d.currentYm, l.category.id),
        weight: l.other && l.currency !== d.base ? -(l.other.remaining ?? 0) : -l.remaining,
      };
    });
}

/**
 * Not over yet, but heading there: what's spent so far plus what the category
 * usually spends in the rest of the month. (A straight-line projection would
 * flag rent paid on the 3rd as "on course to overspend".) From the second week on.
 */
export function onCourseToOverspend(d: InsightData): Insight[] {
  const { elapsedDays, totalDays } = d.budget.pace;
  if (elapsedDays < 7 || elapsedDays >= totalDays) return [];
  return d.budget.lines
    .filter(
      (l) =>
        l.state !== "over" && l.currency === d.base && l.budget > 0 && d.usualRestOfMonth.has(l.category.id),
    )
    .map((l) => ({ l, projected: l.spent + d.usualRestOfMonth.get(l.category.id)! }))
    .filter(({ l, projected }) => projected - l.budget >= minChange(d))
    .map(({ l, projected }) => ({
      id: `on-course:${l.category.id}`,
      tone: "warn" as const,
      title: `${l.category.name} is on course to end ${money(d, projected - l.budget)} over budget`,
      detail: `${money(d, l.spent)} spent by day ${elapsedDays}, and the rest of a month usually adds ${money(d, projected - l.spent)}, against a ${money(d, l.budget)} budget.`,
      href: txnHref(d.currentYm, l.category.id),
      weight: projected - l.budget,
    }));
}

/** This month's spending in a category already beyond a typical full month. */
export function aboveUsualThisMonth(d: InsightData): Insight[] {
  const recent = d.previous.slice(-3);
  if (recent.length < 3) return [];
  const now = d.spend.get(d.currentYm) ?? new Map<number, number>();
  const out: Insight[] = [];
  for (const [id, spent] of now) {
    const values = recent.map((m) => d.spend.get(m)?.get(id) ?? 0);
    const usual = avg(values);
    if (values.filter((v) => v > 0).length < 2 || spent < usual * 1.2 || spent - usual < minChange(d))
      continue;
    // Budgeted categories are covered by the budget insights.
    if (d.budget.lines.some((l) => l.category.id === id)) continue;
    const name = d.categories.get(id)?.name ?? "A category";
    out.push({
      id: `above-usual:${id}`,
      tone: "warn",
      title: `${name} is already ${pct(spent / usual - 1)} above a usual month`,
      detail: `${money(d, spent)} so far, against ${money(d, usual)} a month on average over the last three.`,
      href: txnHref(d.currentYm, id),
      weight: spent - usual,
    });
  }
  return out;
}

/** Last complete month compared with the three before it: the biggest rises and falls. */
export function lastMonthChanges(d: InsightData): Insight[] {
  if (d.previous.length < 4) return [];
  const last = d.previous.at(-1)!;
  const before = d.previous.slice(-4, -1);
  const ids = new Set([
    ...(d.spend.get(last)?.keys() ?? []),
    ...before.flatMap((m) => [...(d.spend.get(m)?.keys() ?? [])]),
  ]);
  const changes = [...ids]
    .map((id) => {
      const values = before.map((m) => d.spend.get(m)?.get(id) ?? 0);
      const now = d.spend.get(last)?.get(id) ?? 0;
      const was = avg(values);
      // Only categories with a pattern: spending in at least two of the three months.
      return { id, was, now, diff: now - was, regular: values.filter((v) => v > 0).length >= 2 };
    })
    .filter((c) => c.regular && Math.abs(c.diff) >= minChange(d) && Math.abs(c.diff) / c.was >= 0.3);
  const name = (id: number) => d.categories.get(id)?.name ?? "A category";
  const month = formatYm(last).split(" ")[0];
  const rises = changes
    .filter((c) => c.diff > 0)
    .sort((a, b) => b.diff - a.diff)
    .slice(0, 2);
  const falls = changes
    .filter((c) => c.diff < 0)
    .sort((a, b) => a.diff - b.diff)
    .slice(0, 2);
  return [
    ...rises.map((c) => ({
      id: `rise:${c.id}`,
      tone: "info" as const,
      title: `${name(c.id)} was ${pct(c.diff / c.was)} higher in ${month}`,
      detail: `${money(d, c.now)} against ${money(d, c.was)} a month on average before that.`,
      href: txnHref(last, c.id),
      weight: c.diff,
    })),
    ...falls.map((c) => ({
      id: `fall:${c.id}`,
      tone: "good" as const,
      title: `${name(c.id)} was ${pct(-c.diff / c.was)} lower in ${month}`,
      detail: `${money(d, c.now)} against ${money(d, c.was)} a month on average before that.`,
      href: txnHref(last, c.id),
      weight: -c.diff,
    })),
  ];
}

/** How last month's savings rate compares with the six months before. */
export function savingsRate(d: InsightData): Insight[] {
  const rate = (m: string) => {
    const inc = d.income.get(m) ?? 0;
    return inc > 0 ? (inc - total(d.spend.get(m))) / inc : null;
  };
  const last = d.previous.at(-1);
  if (!last) return [];
  const now = rate(last);
  const earlier = d.previous
    .slice(0, -1)
    .slice(-6)
    .map(rate)
    .filter((r): r is number => r !== null);
  if (now === null || earlier.length < 3) return [];
  const usual = avg(earlier);
  const month = formatYm(last).split(" ")[0];
  if (now < 0) {
    return [
      {
        id: "savings-negative",
        tone: "alert",
        title: `You spent more than you earned in ${month}`,
        detail: `Spending was ${pct(-now)} above income.`,
        href: `/?month=${last}`,
        weight: 1e12,
      },
    ];
  }
  if (Math.abs(now - usual) < 0.05) return [];
  const better = now > usual;
  return [
    {
      id: "savings-rate",
      tone: better ? "good" : "warn",
      title: `You saved ${pct(now)} of your income in ${month}`,
      detail: `${better ? "Up" : "Down"} from ${pct(usual)} on average over the months before.`,
      href: `/?month=${last}`,
      weight: Math.round(Math.abs(now - usual) * 1e6),
    },
  ];
}

/** Income noticeably lower last month than usual. */
export function incomeDrop(d: InsightData): Insight[] {
  if (d.previous.length < 4) return [];
  const last = d.previous.at(-1)!;
  const usual = avg(d.previous.slice(-4, -1).map((m) => d.income.get(m) ?? 0));
  const now = d.income.get(last) ?? 0;
  if (usual <= 0 || now >= usual * 0.75) return [];
  return [
    {
      id: "income-drop",
      tone: "warn",
      title: `Income was ${pct(1 - now / usual)} lower in ${formatYm(last).split(" ")[0]}`,
      detail: `${money(d, now)} against ${money(d, usual)} a month on average before that.`,
      href: `/transactions?${new URLSearchParams({ month: last, kind: "income" })}`,
      weight: usual - now,
    },
  ];
}

const percentile = (xs: number[], p: number) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
};

/**
 * A one-off expense far bigger than anything usual for its category this month:
 * at least twice the category's 90th-percentile expense. Recurring items are skipped.
 */
export function largeExpenses(d: InsightData): Insight[] {
  return d.thisMonth
    .flatMap((t) => {
      const past = d.history.get(t.categoryId) ?? [];
      if (t.recurring || past.length < 5) return [];
      const high = percentile(past, 0.9);
      if (high <= 0 || t.amount < high * 2 || t.amount < minChange(d)) return [];
      const name = d.categories.get(t.categoryId)?.name ?? "a category";
      return [
        {
          id: `large:${t.id}`,
          tone: "info" as const,
          title: `A ${money(d, t.amount)} ${name} expense on ${formatDay(t.date)}`,
          detail: `${t.note ? `"${t.note}" is` : "That's"} well above your usual ${name.toLowerCase()} spending; most are under ${money(d, high)}.`,
          href: txnHref(d.currentYm, t.categoryId),
          weight: t.amount,
        },
      ];
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);
}

export function overdueBills(d: InsightData): Insight[] {
  if (!d.overdueBills.length) return [];
  const names = d.overdueBills.map((b) => b.name);
  return [
    {
      id: "overdue-bills",
      tone: "alert",
      title: names.length === 1 ? `${names[0]} is overdue` : `${names.length} bills are overdue`,
      detail: `${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}. Mark them paid or skip them.`,
      href: "/recurring",
      weight: names.length,
    },
  ];
}

export function goalsBehind(d: InsightData): Insight[] {
  return d.goals
    .filter((g) => !g.archived && (g.progress.status === "behind" || g.progress.status === "overdue"))
    .map((g) => ({
      id: `goal:${g.id}`,
      tone: "warn" as const,
      title: g.progress.status === "overdue" ? `${g.name} passed its target date` : `${g.name} is behind`,
      detail:
        g.progress.perMonthNeeded !== null
          ? `Save ${formatMoney(g.progress.perMonthNeeded, g.currency, { whole: true })} a month to reach it by ${formatYm(g.deadline!.slice(0, 7))}.`
          : `${formatMoney(g.progress.remaining, g.currency, { whole: true })} still to go.`,
      href: "/savings",
      weight: g.progress.remaining,
    }));
}

export function subscriptions(d: InsightData): Insight[] {
  if (!d.subscriptionsMonthly) return [];
  return [
    {
      id: "subscriptions",
      tone: "info",
      title: `Subscriptions cost ${money(d, d.subscriptionsMonthly)} a month`,
      detail: `That's ${money(d, d.subscriptionsMonthly * 12)} a year. Worth a look for any you no longer use.`,
      href: "/recurring/subscriptions",
      weight: d.subscriptionsMonthly,
    },
  ];
}

const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

export function busiestDay(d: InsightData): Insight[] {
  const sum = d.weekdays.reduce((a, b) => a + b, 0);
  if (sum <= 0) return [];
  const top = d.weekdays.indexOf(Math.max(...d.weekdays));
  const share = d.weekdays[top] / sum;
  if (share < (1 / 7) * 1.5) return [];
  return [
    {
      id: "busiest-day",
      tone: "info",
      title: `${DAY_NAMES[top]} are your biggest spending day`,
      detail: `${pct(share)} of your spending over the last three months happened on ${DAY_NAMES[top]}.`,
      weight: d.weekdays[top],
    },
  ];
}

export function lotsInOther(d: InsightData): Insight[] {
  if (!d.other || d.other.share < 0.15 || d.other.amount < minChange(d)) return [];
  const name = d.categories.get(d.other.categoryId)?.name ?? "Other";
  return [
    {
      id: "other-share",
      tone: "info",
      title: `${pct(d.other.share)} of recent spending is in "${name}"`,
      detail: "Giving those transactions a proper category makes your budgets and charts more useful.",
      href: `/transactions?${new URLSearchParams({ month: "all", category: String(d.other.categoryId) })}`,
      weight: d.other.amount,
    },
  ];
}

export const RULES = [
  overBudget,
  overdueBills,
  savingsRate,
  onCourseToOverspend,
  aboveUsualThisMonth,
  incomeDrop,
  goalsBehind,
  lastMonthChanges,
  largeExpenses,
  subscriptions,
  lotsInOther,
  busiestDay,
];

const TONE_ORDER: Record<Tone, number> = { alert: 0, warn: 1, good: 2, info: 3 };

export function runRules(d: InsightData): Insight[] {
  return RULES.flatMap((rule) => rule(d)).sort(
    (a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || b.weight - a.weight,
  );
}
