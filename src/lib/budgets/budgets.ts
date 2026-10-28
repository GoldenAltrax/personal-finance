/**
 * Monthly budgets per expense category, and how actual spending compares.
 *
 * A budget is set in one currency. Spending is converted per transaction at
 * that transaction's own rate (exact, like everywhere else); the budget amount
 * is shown in the other currency at the month's rate (latest rate on or
 * before the month's last day).
 */
import { and, asc, between, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { CURRENCIES, budgets, categories, transactions, type Currency } from "@/db/schema";
import { isYm, monthBounds, prevYm } from "@/lib/dates";
import { UserError, parseInput } from "@/lib/errors";
import { closestRate } from "@/lib/fx-rates";
import { convert, dualAmount, otherCurrency, parseAmount, sumMinor } from "@/lib/money";
import { assertMonthEditable, formatYm } from "@/lib/months";
import {
  budgetState,
  expectedSpend,
  monthProgress,
  projectedSpend,
  usedRatio,
  type BudgetState,
} from "./math";

export type Budget = typeof budgets.$inferSelect;
type CategoryRow = typeof categories.$inferSelect;
type Dual = Record<Currency, number>;

const zero = (): Dual => ({ INR: 0, USD: 0 });

// ---------------------------------------------------------------- report

export interface CategoryRef {
  id: number;
  name: string;
  color: string;
  icon: string;
  archived: boolean;
}

export interface BudgetLine {
  category: CategoryRef;
  currency: Currency;
  /** All in `currency`; spending converted at each transaction's own rate. */
  budget: number;
  spent: number;
  remaining: number;
  ratio: number | null;
  state: BudgetState;
  /** The same figures converted at the month's rate, or null if no exchange rate is known. */
  other: { currency: Currency; budget: number; spent: number; remaining: number } | null;
}

export interface BudgetReport {
  ym: string;
  base: Currency;
  /** The other currency, when an exchange rate is known. Without one, only `base` totals are meaningful. */
  secondary: Currency | null;
  lines: BudgetLine[];
  /** Expense categories with spending this month but no budget. */
  unbudgeted: { category: CategoryRef; spent: Dual }[];
  /** Totals in each currency (see `secondary`). */
  totals: {
    budget: Dual;
    budgetedSpent: Dual;
    remaining: Dual;
    unbudgetedSpent: Dual;
    allSpent: Dual;
  };
  /** Overall state of budgeted spending (null when nothing is budgeted). */
  state: BudgetState | null;
  pace: {
    elapsedDays: number;
    totalDays: number;
    /** Budgeted spend expected by today if spread evenly, in base currency. */
    expected: number;
    /** Month-end budgeted spend at the current rate, in base currency. */
    projected: number;
  };
}

export interface ReportInput {
  ym: string;
  today: string;
  base: Currency;
  /** Month's USD→INR rate; null only when no rate has ever been stored. */
  rate: number | null;
  /** Expense categories in display order. */
  categories: CategoryRef[];
  budgets: { categoryId: number; amountMinor: number; currency: Currency }[];
  /** The month's expense transactions. */
  spending: { categoryId: number; amountMinor: number; currency: Currency; fxRateMicro: number }[];
}

export function buildBudgetReport(input: ReportInput): BudgetReport {
  const { rate, base } = input;
  const secondary = rate === null ? null : otherCurrency(base);
  const at = (minor: number, from: Currency, to: Currency) => {
    if (from === to) return minor;
    if (rate !== null) return convert(minor, from, to, rate);
    // Saving a budget in the non-base currency first makes sure a rate exists.
    if (to === base) throw new Error(`A ${from} budget needs an exchange rate`);
    return 0;
  };

  const spentBy = new Map<number, Dual>();
  for (const t of input.spending) {
    const d = dualAmount(t.amountMinor, t.currency, t.fxRateMicro);
    const acc = spentBy.get(t.categoryId) ?? zero();
    spentBy.set(t.categoryId, { INR: acc.INR + d.INR, USD: acc.USD + d.USD });
  }
  const budgetBy = new Map(input.budgets.map((b) => [b.categoryId, b]));

  const lines: BudgetLine[] = [];
  const unbudgeted: BudgetReport["unbudgeted"] = [];
  for (const category of input.categories) {
    const spent = spentBy.get(category.id) ?? zero();
    const b = budgetBy.get(category.id);
    if (!b) {
      if (spent.INR || spent.USD) unbudgeted.push({ category, spent });
      continue;
    }
    const cur = b.currency;
    const oc = otherCurrency(cur);
    const remaining = b.amountMinor - spent[cur];
    lines.push({
      category,
      currency: cur,
      budget: b.amountMinor,
      spent: spent[cur],
      remaining,
      ratio: usedRatio(spent[cur], b.amountMinor),
      state: budgetState(spent[cur], b.amountMinor),
      other:
        rate === null
          ? null
          : // A straight conversion of the figures above, so both currencies tell the same story.
            {
              currency: oc,
              budget: convert(b.amountMinor, cur, oc, rate),
              spent: convert(spent[cur], cur, oc, rate),
              remaining: convert(remaining, cur, oc, rate),
            },
    });
  }

  const sumDual = (values: Dual[]): Dual => ({
    INR: sumMinor(values.map((v) => v.INR)),
    USD: sumMinor(values.map((v) => v.USD)),
  });
  const budgetTotal: Dual = {
    INR: sumMinor(lines.map((l) => at(l.budget, l.currency, "INR"))),
    USD: sumMinor(lines.map((l) => at(l.budget, l.currency, "USD"))),
  };
  const budgetedSpent = sumDual(lines.map((l) => spentBy.get(l.category.id) ?? zero()));
  const unbudgetedSpent = sumDual(unbudgeted.map((u) => u.spent));
  // Remaining is worked out in the base currency and converted, so its sign never flips between currencies.
  const baseRemaining = budgetTotal[base] - budgetedSpent[base];
  const remaining = {
    [base]: baseRemaining,
    [otherCurrency(base)]: at(baseRemaining, base, otherCurrency(base)),
  } as Dual;

  const { elapsedDays, totalDays } = monthProgress(input.ym, input.today);

  return {
    ym: input.ym,
    base,
    secondary,
    lines,
    unbudgeted,
    totals: {
      budget: budgetTotal,
      budgetedSpent,
      remaining,
      unbudgetedSpent,
      allSpent: sumDual([budgetedSpent, unbudgetedSpent]),
    },
    state: lines.length ? budgetState(budgetedSpent[base], budgetTotal[base]) : null,
    pace: {
      elapsedDays,
      totalDays,
      expected: expectedSpend(budgetTotal[base], elapsedDays, totalDays),
      projected: projectedSpend(budgetedSpent[base], elapsedDays, totalDays),
    },
  };
}

const toRef = ({ id, name, color, icon, archived }: CategoryRow): CategoryRef => ({
  id,
  name,
  color,
  icon,
  archived,
});

export function listBudgets(db: Db, ym: string): Budget[] {
  return db.select().from(budgets).where(eq(budgets.ym, ym)).all();
}

function monthExpenses(db: Db, ym: string) {
  const { start, end } = monthBounds(ym);
  return db
    .select({
      categoryId: transactions.categoryId,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      fxRateMicro: transactions.fxRateMicro,
    })
    .from(transactions)
    .where(and(eq(transactions.kind, "expense"), between(transactions.date, start, end)))
    .all();
}

/** A month's spending per expense category, in both currencies (each transaction at its own rate). */
export function spendByCategory(db: Db, ym: string): Map<number, Dual> {
  const out = new Map<number, Dual>();
  for (const t of monthExpenses(db, ym)) {
    const d = dualAmount(t.amountMinor, t.currency, t.fxRateMicro);
    const acc = out.get(t.categoryId) ?? zero();
    out.set(t.categoryId, { INR: acc.INR + d.INR, USD: acc.USD + d.USD });
  }
  return out;
}

/** Load everything for a month's report. */
export function budgetReport(db: Db, ym: string, opts: { base: Currency; today: string }): BudgetReport {
  const { end } = monthBounds(ym);
  const monthBudgets = listBudgets(db, ym);
  const budgeted = new Set(monthBudgets.map((b) => b.categoryId));
  const spending = monthExpenses(db, ym);
  const spentIn = new Set(spending.map((s) => s.categoryId));

  const expenseCategories = db
    .select()
    .from(categories)
    .where(eq(categories.kind, "expense"))
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all()
    // Archived categories still show if this month budgeted or used them.
    .filter((c) => !c.archived || budgeted.has(c.id) || spentIn.has(c.id));

  return buildBudgetReport({
    ym,
    today: opts.today,
    base: opts.base,
    rate: closestRate(db, end),
    categories: expenseCategories.map(toRef),
    budgets: monthBudgets,
    spending,
  });
}

// ---------------------------------------------------------------- editing

const entrySchema = z.object({
  categoryId: z.coerce.number().int().positive(),
  // Empty means "no budget".
  amount: z.string().max(30),
  currency: z.enum(CURRENCIES, "Choose a currency."),
});

export const budgetEntriesSchema = z
  .array(entrySchema)
  .max(500)
  .refine(
    (list) => new Set(list.map((e) => e.categoryId)).size === list.length,
    "Each category can appear once.",
  );

/**
 * Set (or clear, with an empty amount) the budgets for the given categories in one go.
 * Categories not listed are left alone.
 */
export function setMonthBudgets(db: Db, ym: string, entries: unknown, now?: Date): void {
  if (!isYm(ym)) throw new UserError("Invalid month.");
  const list = parseInput(budgetEntriesSchema, entries);
  assertMonthEditable(db, ym, now);

  db.transaction((tx) => {
    for (const entry of list) {
      const category = tx.select().from(categories).where(eq(categories.id, entry.categoryId)).get();
      if (!category || category.kind !== "expense")
        throw new UserError("Budgets are for expense categories only.");
      const where = and(eq(budgets.ym, ym), eq(budgets.categoryId, category.id));

      if (!entry.amount.trim()) {
        tx.delete(budgets).where(where).run();
        continue;
      }
      const amount = parseAmount(entry.amount);
      if (amount === null) {
        throw new UserError(`${category.name}: enter an amount like 5000 or 1,250.50, or leave it empty.`);
      }
      const existing = tx.select().from(budgets).where(where).get();
      if (category.archived && !existing) {
        throw new UserError(`"${category.name}" is archived. Restore it in Settings to budget for it.`);
      }
      tx.insert(budgets)
        .values({ ym, categoryId: category.id, amountMinor: amount, currency: entry.currency })
        .onConflictDoUpdate({
          target: [budgets.ym, budgets.categoryId],
          set: { amountMinor: amount, currency: entry.currency, updatedAt: new Date() },
        })
        .run();
    }
  });
}

/**
 * Copy last month's budgets into `ym`, for categories that don't have one yet.
 * Archived categories are skipped. Returns how many budgets were added.
 */
export function copyPreviousMonthBudgets(db: Db, ym: string, now?: Date): number {
  if (!isYm(ym)) throw new UserError("Invalid month.");
  assertMonthEditable(db, ym, now);
  const from = prevYm(ym);
  const source = db
    .select({ categoryId: budgets.categoryId, amountMinor: budgets.amountMinor, currency: budgets.currency })
    .from(budgets)
    .innerJoin(categories, eq(categories.id, budgets.categoryId))
    .where(and(eq(budgets.ym, from), eq(categories.archived, false)))
    .all();
  if (source.length === 0) throw new UserError(`${formatYm(from)} has no budgets to copy.`);

  return db.transaction((tx) => {
    const existing = new Set(listBudgets(tx, ym).map((b) => b.categoryId));
    const missing = source.filter((s) => !existing.has(s.categoryId));
    if (missing.length)
      tx.insert(budgets)
        .values(missing.map((s) => ({ ...s, ym })))
        .run();
    return missing.length;
  });
}
