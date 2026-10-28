/**
 * Dashboard figures. One query loads the 12 months ending at the selected
 * month; everything else is pure aggregation, done in both currencies
 * (each transaction at its own rate) so the page can show either.
 */
import { between } from "drizzle-orm";
import type { Db } from "@/db/client";
import { categories, transactions, type Currency, type TxnKind } from "@/db/schema";
import { budgetReport, type BudgetReport, type CategoryRef } from "@/lib/budgets/budgets";
import { cumulativeByDay, monthProgress } from "@/lib/budgets/math";
import { addMonths, monthBounds, prevYm, ymOf, ymRange } from "@/lib/dates";
import { dualAmount } from "@/lib/money";

export type Dual = Record<Currency, number>;
const zero = (): Dual => ({ INR: 0, USD: 0 });
const add = (a: Dual, b: Dual): Dual => ({ INR: a.INR + b.INR, USD: a.USD + b.USD });

export interface TxnLite {
  date: string;
  kind: TxnKind;
  categoryId: number;
  amountMinor: number;
  currency: Currency;
  fxRateMicro: number;
}

const dual = (t: TxnLite) => dualAmount(t.amountMinor, t.currency, t.fxRateMicro);

export function monthTotals(rows: readonly TxnLite[]): { income: Dual; expense: Dual } {
  let income = zero();
  let expense = zero();
  for (const t of rows) {
    if (t.kind === "income") income = add(income, dual(t));
    else expense = add(expense, dual(t));
  }
  return { income, expense };
}

/** (income − spent) / income, or null with no income. Negative when spending exceeds income. */
export function savingsRate(income: number, expense: number): number | null {
  return income > 0 ? (income - expense) / income : null;
}

/** Income and spending per month, oldest first, one entry per month even when empty. */
export function monthlyTrend(rows: readonly TxnLite[], months: readonly string[]) {
  const by = new Map(months.map((ym) => [ym, { ym, income: zero(), expense: zero() }]));
  for (const t of rows) {
    const m = by.get(ymOf(t.date));
    if (!m) continue;
    if (t.kind === "income") m.income = add(m.income, dual(t));
    else m.expense = add(m.expense, dual(t));
  }
  return [...by.values()];
}

/** Spending per category for a set of rows. */
export function spendingByCategory(rows: readonly TxnLite[]): Map<number, Dual> {
  const out = new Map<number, Dual>();
  for (const t of rows) {
    if (t.kind !== "expense") continue;
    out.set(t.categoryId, add(out.get(t.categoryId) ?? zero(), dual(t)));
  }
  return out;
}

export interface Slice {
  /** null for the folded "Other" slice. */
  category: CategoryRef | null;
  spent: Dual;
  share: number;
}

/**
 * Spending split for the donut: the biggest categories, with the tail folded into
 * "Other" so there are never more than `maxSlices` segments.
 */
export function spendingSlices(
  byCategory: ReadonlyMap<number, Dual>,
  cats: ReadonlyMap<number, CategoryRef>,
  cur: Currency,
  maxSlices = 6,
): Slice[] {
  const sorted = [...byCategory.entries()]
    .filter(([, d]) => d[cur] > 0)
    .sort((a, b) => b[1][cur] - a[1][cur] || a[0] - b[0]);
  const total = sorted.reduce((s, [, d]) => s + d[cur], 0);
  if (total === 0) return [];
  const keep = sorted.length > maxSlices ? sorted.slice(0, maxSlices - 1) : sorted;
  const rest = sorted.slice(keep.length);
  const slices: Slice[] = keep.map(([id, spent]) => ({
    category: cats.get(id) ?? null,
    spent,
    share: spent[cur] / total,
  }));
  if (rest.length) {
    const spent = rest.reduce((s, [, d]) => add(s, d), zero());
    slices.push({ category: null, spent, share: spent[cur] / total });
  }
  return slices;
}

export interface CategoryChange {
  category: CategoryRef;
  current: Dual;
  previous: Dual;
  /** current − previous */
  change: Dual;
  /** Relative change in `cur`, or null when last month was zero. */
  pct: number | null;
}

/** Month-over-month spending change per category, biggest moves first. */
export function categoryChanges(
  current: ReadonlyMap<number, Dual>,
  previous: ReadonlyMap<number, Dual>,
  cats: ReadonlyMap<number, CategoryRef>,
  cur: Currency,
): CategoryChange[] {
  const ids = new Set([...current.keys(), ...previous.keys()]);
  const out: CategoryChange[] = [];
  for (const id of ids) {
    const category = cats.get(id);
    if (!category) continue;
    const c = current.get(id) ?? zero();
    const p = previous.get(id) ?? zero();
    out.push({
      category,
      current: c,
      previous: p,
      change: { INR: c.INR - p.INR, USD: c.USD - p.USD },
      pct: p[cur] > 0 ? (c[cur] - p[cur]) / p[cur] : null,
    });
  }
  return out.sort(
    (a, b) =>
      Math.abs(b.change[cur]) - Math.abs(a.change[cur]) || a.category.name.localeCompare(b.category.name),
  );
}

export interface PacePoint {
  day: number;
  /** Cumulative spending; null for days after today. */
  actual: number | null;
  /** Cumulative budget if spread evenly; null when nothing is budgeted. */
  budget: number | null;
}

/** Cumulative daily spending against an even budget pace, in `cur`. */
export function dailyPace(
  rows: readonly TxnLite[],
  ym: string,
  today: string,
  cur: Currency,
  budgetTotal: number | null,
): PacePoint[] {
  const byDate = new Map<string, number>();
  for (const t of rows) {
    if (t.kind !== "expense" || ymOf(t.date) !== ym) continue;
    byDate.set(t.date, (byDate.get(t.date) ?? 0) + dual(t)[cur]);
  }
  const series = cumulativeByDay(ym, byDate);
  const { elapsedDays, totalDays } = monthProgress(ym, today);
  return series.map((value, i) => ({
    day: i + 1,
    actual: i < elapsedDays ? value : null,
    budget: budgetTotal === null ? null : Math.round((budgetTotal * (i + 1)) / totalDays),
  }));
}

// ---------------------------------------------------------------- loading

export interface Dashboard {
  ym: string;
  cur: Currency;
  totals: { income: Dual; expense: Dual };
  previousTotals: { income: Dual; expense: Dual };
  budget: BudgetReport;
  trend: ReturnType<typeof monthlyTrend>;
  slices: Slice[];
  changes: CategoryChange[];
  pace: PacePoint[];
}

export function loadDashboard(
  db: Db,
  ym: string,
  opts: { cur: Currency; base: Currency; today: string },
): Dashboard {
  const months = ymRange(addMonths(ym, -11), ym);
  const rows: TxnLite[] = db
    .select({
      date: transactions.date,
      kind: transactions.kind,
      categoryId: transactions.categoryId,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      fxRateMicro: transactions.fxRateMicro,
    })
    .from(transactions)
    .where(between(transactions.date, monthBounds(months[0]).start, monthBounds(ym).end))
    .all();
  const cats = new Map(
    db
      .select()
      .from(categories)
      .all()
      .map((c) => [c.id, { id: c.id, name: c.name, color: c.color, icon: c.icon, archived: c.archived }]),
  );

  const inMonth = (m: string) => rows.filter((r) => ymOf(r.date) === m);
  const current = inMonth(ym);
  const previous = inMonth(prevYm(ym));
  const budget = budgetReport(db, ym, { base: opts.base, today: opts.today });
  // Budget totals in the viewing currency need the month's rate (absent only before any rate exists).
  const budgetTotal =
    budget.lines.length && (opts.cur === opts.base || budget.secondary)
      ? budget.totals.budget[opts.cur]
      : null;
  const currentByCategory = spendingByCategory(current);

  return {
    ym,
    cur: opts.cur,
    totals: monthTotals(current),
    previousTotals: monthTotals(previous),
    budget,
    trend: monthlyTrend(rows, months),
    slices: spendingSlices(currentByCategory, cats, opts.cur),
    changes: categoryChanges(currentByCategory, spendingByCategory(previous), cats, opts.cur),
    pace: dailyPace(current, ym, opts.today, opts.cur, budgetTotal),
  };
}
