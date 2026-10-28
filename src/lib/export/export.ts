/**
 * Exports: transactions as CSV, or everything (except login data) as JSON.
 * Amounts are exact decimal strings; the JSON also keeps minor units.
 */
import { and, asc, eq, gte, lte, type SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  budgets,
  categories,
  fxRates,
  goalContributions,
  goals,
  months,
  netWorthAccounts,
  netWorthSnapshots,
  paymentMethods,
  recurringRules,
  tags,
  transactionTags,
  transactions,
} from "@/db/schema";
import { toCsv } from "@/lib/csv/csv";
import { formatRate } from "@/lib/fx";
import { dualAmount, minorToDecimalString } from "@/lib/money";

export interface Range {
  from?: string | null;
  to?: string | null;
}

function txnRows(db: Db, range: Range) {
  const where: SQL[] = [];
  if (range.from) where.push(gte(transactions.date, range.from));
  if (range.to) where.push(lte(transactions.date, range.to));
  const rows = db
    .select({ t: transactions, category: categories.name, method: paymentMethods.name })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(paymentMethods, eq(paymentMethods.id, transactions.paymentMethodId))
    .where(and(...where))
    .orderBy(asc(transactions.date), asc(transactions.id))
    .all();
  const tagRows = db
    .select({ id: transactionTags.transactionId, name: tags.name })
    .from(transactionTags)
    .innerJoin(tags, eq(tags.id, transactionTags.tagId))
    .all();
  const tagsBy = new Map<number, string[]>();
  for (const r of tagRows) tagsBy.set(r.id, [...(tagsBy.get(r.id) ?? []), r.name]);
  return rows.map((r) => ({ ...r, tags: (tagsBy.get(r.t.id) ?? []).sort((a, b) => a.localeCompare(b)) }));
}

export function transactionsCsv(db: Db, range: Range = {}): string {
  const header = [
    "date",
    "type",
    "amount",
    "currency",
    "amount_inr",
    "amount_usd",
    "usd_inr_rate",
    "category",
    "payment_method",
    "note",
    "tags",
    "recurring",
    "imported",
  ];
  const lines = txnRows(db, range).map(({ t, category, method, tags }) => {
    const dual = dualAmount(t.amountMinor, t.currency, t.fxRateMicro);
    return [
      t.date,
      t.kind,
      minorToDecimalString(t.amountMinor),
      t.currency,
      minorToDecimalString(dual.INR),
      minorToDecimalString(dual.USD),
      formatRate(t.fxRateMicro),
      category,
      method,
      t.note,
      tags.join("; "),
      t.fromRecurring ? "yes" : "",
      t.importId ? "yes" : "",
    ];
  });
  return toCsv([header, ...lines]) + "\r\n";
}

/** Everything you entered, for backup or moving elsewhere. Users and sessions are never included. */
export function fullExport(db: Db, now: Date = new Date()) {
  const money = (minor: number) => ({ minor, amount: minorToDecimalString(minor) });
  return {
    app: "personal-finance",
    format: 1,
    exportedAt: now.toISOString(),
    note: "Amounts are in minor units (paise/cents) plus an exact decimal string. Rates are INR per 1 USD.",
    categories: db.select().from(categories).all(),
    paymentMethods: db.select().from(paymentMethods).all(),
    tags: db.select().from(tags).all(),
    transactions: txnRows(db, {}).map(({ t, category, method, tags }) => ({
      id: t.id,
      date: t.date,
      type: t.kind,
      ...money(t.amountMinor),
      currency: t.currency,
      usdInrRate: formatRate(t.fxRateMicro),
      categoryId: t.categoryId,
      category,
      paymentMethodId: t.paymentMethodId,
      paymentMethod: method,
      note: t.note,
      tags,
      recurringRuleId: t.recurringRuleId,
      fromRecurring: t.fromRecurring,
      importId: t.importId,
    })),
    budgets: db.select().from(budgets).all(),
    months: db.select().from(months).all(),
    recurringRules: db.select().from(recurringRules).all(),
    goals: db.select().from(goals).all(),
    goalContributions: db.select().from(goalContributions).all(),
    netWorthAccounts: db.select().from(netWorthAccounts).all(),
    netWorthSnapshots: db.select().from(netWorthSnapshots).all(),
    exchangeRates: db.select().from(fxRates).all(),
  };
}
