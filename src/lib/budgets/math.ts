/**
 * Budget math. Pure functions on integer minor units, shared by the budgets
 * page and the dashboard.
 */
import { daysInMonth, parseYm, ymOf } from "@/lib/dates";

/** Share of a budget at which a category turns amber. */
export const WARN_RATIO = 0.8;

export type BudgetState = "ok" | "warn" | "over";

/** Over when spending exceeds the budget; amber from 80% (inclusive). A zero budget is over at the first rupee. */
export function budgetState(spent: number, budget: number): BudgetState {
  if (spent > budget) return "over";
  // spent / budget >= 0.8, without floats.
  if (budget > 0 && spent * 5 >= budget * 4) return "warn";
  return "ok";
}

/** Fraction of the budget used (1 = all of it), or null for a zero budget. */
export function usedRatio(spent: number, budget: number): number | null {
  return budget > 0 ? spent / budget : null;
}

/** How far through a month `today` is: 0 days for future months, every day for past ones. */
export function monthProgress(ym: string, today: string): { elapsedDays: number; totalDays: number } {
  const { year, month } = parseYm(ym);
  const totalDays = daysInMonth(year, month);
  const current = ymOf(today);
  const elapsedDays = ym < current ? totalDays : ym > current ? 0 : Number(today.slice(8, 10));
  return { elapsedDays, totalDays };
}

/** Budget spread evenly over the month: how much "should" be spent after `elapsedDays`. */
export function expectedSpend(budget: number, elapsedDays: number, totalDays: number): number {
  return Math.round((budget * elapsedDays) / totalDays);
}

/** Month-end spending if the current daily rate continues. */
export function projectedSpend(spent: number, elapsedDays: number, totalDays: number): number {
  return elapsedDays === 0 ? spent : Math.round((spent * totalDays) / elapsedDays);
}

/** Cumulative spend per day of month (index 0 = day 1), from per-date totals. */
export function cumulativeByDay(ym: string, byDate: ReadonlyMap<string, number>): number[] {
  const { year, month } = parseYm(ym);
  const out: number[] = [];
  let running = 0;
  for (let day = 1; day <= daysInMonth(year, month); day++) {
    running += byDate.get(`${ym}-${String(day).padStart(2, "0")}`) ?? 0;
    out.push(running);
  }
  return out;
}
