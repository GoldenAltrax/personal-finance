/**
 * History: the year view (one tile per month) and the yearly summary.
 * Aggregation is pure (buildYearSummary); the loaders only fetch rows.
 */
import { between, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { budgets, categories, transactions, type Currency, type TxnKind } from "@/db/schema";
import { budgetReport, type BudgetReport, type CategoryRef } from "@/lib/budgets/budgets";
import type { BudgetState } from "@/lib/budgets/math";
import { makeYm, ymOf } from "@/lib/dates";
import { monthTotals, savingsRate, type Dual } from "@/lib/dashboard/dashboard";
import { dualAmount } from "@/lib/money";
import { isMonthLocked } from "@/lib/months";

const zero = (): Dual => ({ INR: 0, USD: 0 });
const add = (a: Dual, b: Dual): Dual => ({ INR: a.INR + b.INR, USD: a.USD + b.USD });
const sub = (a: Dual, b: Dual): Dual => ({ INR: a.INR - b.INR, USD: a.USD - b.USD });

export const MIN_YEAR = 1970;
export const MAX_YEAR = 2200;

export function parseYear(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) return null;
  const year = Number(value);
  return year >= MIN_YEAR && year <= MAX_YEAR ? year : null;
}

export const yearMonthsList = (year: number) => Array.from({ length: 12 }, (_, i) => makeYm(year, i + 1));

/** Months of `year` that have happened (all 12 for past years, none for future ones). */
export function coveredMonths(year: number, today: string): number {
  const current = Number(today.slice(0, 4));
  if (year < current) return 12;
  if (year > current) return 0;
  return Number(today.slice(5, 7));
}

/** Years with any transactions or budgets, newest first. */
export function yearsWithData(db: Db): number[] {
  const rows = db.all<{ y: string }>(
    sql`select substr(${transactions.date}, 1, 4) as y from ${transactions}
        union select substr(${budgets.ym}, 1, 4) from ${budgets} order by y desc`,
  );
  return rows.map((r) => Number(r.y));
}

export interface YearRow {
  id: number;
  date: string;
  kind: TxnKind;
  categoryId: number;
  amountMinor: number;
  currency: Currency;
  fxRateMicro: number;
  note: string | null;
}

function yearRows(db: Db, year: number): YearRow[] {
  return db
    .select({
      id: transactions.id,
      date: transactions.date,
      kind: transactions.kind,
      categoryId: transactions.categoryId,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      fxRateMicro: transactions.fxRateMicro,
      note: transactions.note,
    })
    .from(transactions)
    .where(between(transactions.date, `${year}-01-01`, `${year}-12-31`))
    .all();
}

// ---------------------------------------------------------------- year view

export interface MonthSummary {
  ym: string;
  status: "past" | "current" | "future";
  locked: boolean;
  count: number;
  income: Dual;
  expense: Dual;
  net: Dual;
  /** Overall budget state, or null when the month has no budgets. */
  budgetState: BudgetState | null;
  budget: BudgetReport;
}

export function summarizeMonths(
  year: number,
  today: string,
  rows: readonly YearRow[],
  budgetFor: (ym: string) => BudgetReport,
  lockedFor: (ym: string) => boolean,
): MonthSummary[] {
  const currentYm = ymOf(today);
  return yearMonthsList(year).map((ym) => {
    const inMonth = rows.filter((r) => ymOf(r.date) === ym);
    const { income, expense } = monthTotals(inMonth);
    const budget = budgetFor(ym);
    return {
      ym,
      status: ym < currentYm ? "past" : ym === currentYm ? "current" : "future",
      locked: lockedFor(ym),
      count: inMonth.length,
      income,
      expense,
      net: sub(income, expense),
      budgetState: budget.state,
      budget,
    };
  });
}

export function loadYearMonths(
  db: Db,
  year: number,
  opts: { base: Currency; today: string },
): MonthSummary[] {
  return summarizeMonths(
    year,
    opts.today,
    yearRows(db, year),
    (ym) => budgetReport(db, ym, opts),
    (ym) => isMonthLocked(db, ym),
  );
}

// ---------------------------------------------------------------- yearly summary

export interface CategoryYear {
  category: CategoryRef;
  total: Dual;
  /** Same months of the previous year. */
  previous: Dual;
}

export interface YearSummary {
  year: number;
  months: MonthSummary[];
  /** Months the year-on-year comparison covers (Jan..this month for the current year). */
  covered: number;
  totals: { income: Dual; expense: Dual; saved: Dual };
  previous: { income: Dual; expense: Dual; hasData: boolean };
  savingsRate: number | null;
  /** Average spending per covered month. */
  monthlyAverage: Dual;
  expenseByCategory: CategoryYear[];
  incomeByCategory: CategoryYear[];
  budgetRecord: {
    categories: { category: CategoryRef; budgeted: number; over: number }[];
    budgetedMonths: number;
    withinMonths: number;
  };
  largest: (YearRow & { category: CategoryRef; value: Dual })[];
}

export function buildYearSummary(input: {
  year: number;
  today: string;
  cur: Currency;
  months: MonthSummary[];
  rows: readonly YearRow[];
  previousRows: readonly YearRow[];
  cats: ReadonlyMap<number, CategoryRef>;
}): YearSummary {
  const { cur, cats } = input;
  const covered = coveredMonths(input.year, input.today);
  const inCovered = (r: YearRow) => Number(r.date.slice(5, 7)) <= covered;

  const totals = monthTotals(input.rows);
  const prevRows = input.previousRows.filter(inCovered);
  const previous = monthTotals(prevRows);
  const rate = savingsRate(totals.income[cur], totals.expense[cur]);

  const byCategory = (kind: TxnKind): CategoryYear[] => {
    const now = new Map<number, Dual>();
    const before = new Map<number, Dual>();
    for (const r of input.rows)
      if (r.kind === kind)
        now.set(
          r.categoryId,
          add(now.get(r.categoryId) ?? zero(), dualAmount(r.amountMinor, r.currency, r.fxRateMicro)),
        );
    for (const r of prevRows)
      if (r.kind === kind)
        before.set(
          r.categoryId,
          add(before.get(r.categoryId) ?? zero(), dualAmount(r.amountMinor, r.currency, r.fxRateMicro)),
        );
    return [...now.entries()]
      .filter(([id]) => cats.has(id))
      .map(([id, total]) => ({ category: cats.get(id)!, total, previous: before.get(id) ?? zero() }))
      .sort((a, b) => b.total[cur] - a.total[cur] || a.category.name.localeCompare(b.category.name));
  };

  const record = new Map<number, { category: CategoryRef; budgeted: number; over: number }>();
  let budgetedMonths = 0;
  let withinMonths = 0;
  for (const m of input.months) {
    if (m.status === "future" || !m.budgetState) continue;
    budgetedMonths++;
    if (m.budgetState !== "over") withinMonths++;
    for (const line of m.budget.lines) {
      const r = record.get(line.category.id) ?? { category: line.category, budgeted: 0, over: 0 };
      r.budgeted++;
      if (line.state === "over") r.over++;
      record.set(line.category.id, r);
    }
  }

  const largest = input.rows
    .filter((r) => r.kind === "expense" && cats.has(r.categoryId))
    .map((r) => ({
      ...r,
      category: cats.get(r.categoryId)!,
      value: dualAmount(r.amountMinor, r.currency, r.fxRateMicro),
    }))
    .sort((a, b) => b.value[cur] - a.value[cur] || b.date.localeCompare(a.date))
    .slice(0, 10);

  return {
    year: input.year,
    months: input.months,
    covered,
    totals: { ...totals, saved: sub(totals.income, totals.expense) },
    previous: { ...previous, hasData: prevRows.length > 0 },
    savingsRate: rate,
    monthlyAverage:
      covered > 0
        ? { INR: Math.round(totals.expense.INR / covered), USD: Math.round(totals.expense.USD / covered) }
        : zero(),
    expenseByCategory: byCategory("expense"),
    incomeByCategory: byCategory("income"),
    budgetRecord: {
      categories: [...record.values()].sort(
        (a, b) =>
          b.over - a.over || b.budgeted - a.budgeted || a.category.name.localeCompare(b.category.name),
      ),
      budgetedMonths,
      withinMonths,
    },
    largest,
  };
}

export function loadYearSummary(
  db: Db,
  year: number,
  opts: { base: Currency; cur: Currency; today: string },
): YearSummary {
  const rows = yearRows(db, year);
  const cats = new Map(
    db
      .select()
      .from(categories)
      .all()
      .map((c) => [c.id, { id: c.id, name: c.name, color: c.color, icon: c.icon, archived: c.archived }]),
  );
  const months = summarizeMonths(
    year,
    opts.today,
    rows,
    (ym) => budgetReport(db, ym, opts),
    (ym) => isMonthLocked(db, ym),
  );
  return buildYearSummary({
    year,
    today: opts.today,
    cur: opts.cur,
    months,
    rows,
    previousRows: yearRows(db, year - 1),
    cats,
  });
}
