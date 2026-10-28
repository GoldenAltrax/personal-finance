/**
 * Gathers the numbers the insight rules need, in the base currency. Everything
 * is computed locally from your own data; nothing leaves the server.
 */
import { between } from "drizzle-orm";
import type { Db } from "@/db/client";
import { categories, transactions, type Currency } from "@/db/schema";
import { budgetReport } from "@/lib/budgets/budgets";
import { addDays, addMonths, monthBounds, ymOf, ymRange } from "@/lib/dates";
import { listGoals } from "@/lib/goals/goals";
import { closestRate } from "@/lib/fx-rates";
import { convert } from "@/lib/money";
import { listRules, upcoming } from "@/lib/recurring/recurring";
import { summarizeSubscriptions } from "@/lib/recurring/subscriptions";
import { runRules, type Insight, type InsightData } from "./rules";

export type { Insight };

const PREVIOUS_MONTHS = 7;

export function loadInsightData(db: Db, { today, base }: { today: string; base: Currency }): InsightData {
  const currentYm = ymOf(today);
  const previous = ymRange(addMonths(currentYm, -PREVIOUS_MONTHS), addMonths(currentYm, -1));
  const rows = db
    .select({
      id: transactions.id,
      date: transactions.date,
      kind: transactions.kind,
      categoryId: transactions.categoryId,
      amountMinor: transactions.amountMinor,
      currency: transactions.currency,
      fxRateMicro: transactions.fxRateMicro,
      note: transactions.note,
      fromRecurring: transactions.fromRecurring,
    })
    .from(transactions)
    .where(between(transactions.date, monthBounds(previous[0]).start, today))
    .all()
    .map((t) => ({ ...t, value: convert(t.amountMinor, t.currency, base, t.fxRateMicro) }));

  const spend = new Map<string, Map<number, number>>();
  const income = new Map<string, number>();
  for (const t of rows) {
    const ym = ymOf(t.date);
    if (t.kind === "income") {
      income.set(ym, (income.get(ym) ?? 0) + t.value);
    } else {
      const m = spend.get(ym) ?? new Map<number, number>();
      m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.value);
      spend.set(ym, m);
    }
  }

  const expenses = rows.filter((t) => t.kind === "expense");
  const sixMonthsAgo = monthBounds(addMonths(currentYm, -6)).start;
  const history = new Map<number, number[]>();
  for (const t of expenses) {
    if (t.date < sixMonthsAgo || ymOf(t.date) === currentYm) continue;
    history.set(t.categoryId, [...(history.get(t.categoryId) ?? []), t.value]);
  }

  // What each category usually spends after today's day of the month, over the last three months.
  const day = Number(today.slice(8, 10));
  const lastThree = new Set(previous.slice(-3));
  const usualRestOfMonth = new Map<number, number>();
  for (const t of expenses) {
    if (!lastThree.has(ymOf(t.date)) || Number(t.date.slice(8, 10)) <= day) continue;
    usualRestOfMonth.set(t.categoryId, (usualRestOfMonth.get(t.categoryId) ?? 0) + t.value / 3);
  }
  // Categories seen in those months but with nothing after this day usually add nothing more.
  for (const t of expenses)
    if (lastThree.has(ymOf(t.date)) && !usualRestOfMonth.has(t.categoryId))
      usualRestOfMonth.set(t.categoryId, 0);

  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  const since = addDays(today, -90);
  for (const t of expenses)
    if (t.date > since) weekdays[new Date(`${t.date}T00:00:00Z`).getUTCDay()] += t.value;

  const cats = db.select().from(categories).all();
  const otherCat = cats.find((c) => c.kind === "expense" && c.name.toLowerCase() === "other");
  const last30 = expenses.filter((t) => t.date > addDays(today, -30));
  const last30Total = last30.reduce((a, t) => a + t.value, 0);
  const otherAmount = otherCat
    ? last30.filter((t) => t.categoryId === otherCat.id).reduce((a, t) => a + t.value, 0)
    : 0;

  const rules = listRules(db);
  const subs = summarizeSubscriptions(rules, { today, rate: closestRate(db, today), sortBy: base });

  return {
    today,
    base,
    currentYm,
    previous,
    spend,
    income,
    categories: new Map(cats.map((c) => [c.id, { id: c.id, name: c.name }])),
    thisMonth: expenses
      .filter((t) => ymOf(t.date) === currentYm)
      .map((t) => ({
        id: t.id,
        date: t.date,
        categoryId: t.categoryId,
        amount: t.value,
        note: t.note,
        recurring: t.fromRecurring,
      })),
    usualRestOfMonth,
    history,
    weekdays,
    other:
      otherCat && last30Total > 0
        ? { categoryId: otherCat.id, share: otherAmount / last30Total, amount: otherAmount }
        : null,
    budget: budgetReport(db, currentYm, { base, today }),
    goals: listGoals(db, today),
    overdueBills: upcoming(rules, { today, days: 0 })
      .filter((u) => u.overdue && u.actionable)
      .map((u) => ({ name: u.rule.name, date: u.date })),
    subscriptionsMonthly: subs.totals.monthly[base],
  };
}

export function loadInsights(db: Db, opts: { today: string; base: Currency }): Insight[] {
  return runRules(loadInsightData(db, opts));
}
