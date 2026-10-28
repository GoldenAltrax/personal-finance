/** Listing, searching and filtering transactions. */
import { and, between, desc, eq, isNull, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  categories,
  paymentMethods,
  tags,
  transactionTags,
  transactions,
  type Currency,
  type TxnKind,
} from "@/db/schema";
import { monthBounds } from "@/lib/dates";
import { dualAmount, parseAmount, sumMinor } from "@/lib/money";
import { tagsFor } from "./transactions";

import type { TransactionFilters } from "./filters";

export const PAGE_SIZE = 50;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const like = (column: SQLWrapper, pattern: string) => sql`${column} like ${pattern} escape '\\'`;

function whereClause(f: TransactionFilters): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];
  if (f.month !== "all") {
    const { start, end } = monthBounds(f.month);
    conditions.push(between(transactions.date, start, end));
  }
  if (f.kind) conditions.push(eq(transactions.kind, f.kind));
  if (f.category) conditions.push(eq(transactions.categoryId, f.category));
  if (f.method === "none") conditions.push(isNull(transactions.paymentMethodId));
  else if (f.method) conditions.push(eq(transactions.paymentMethodId, f.method));
  if (f.tag) {
    conditions.push(
      sql`exists (select 1 from ${transactionTags} where ${transactionTags.transactionId} = ${transactions.id} and ${transactionTags.tagId} = ${f.tag})`,
    );
  }
  if (f.q) {
    const pattern = `%${escapeLike(f.q)}%`;
    const amount = parseAmount(f.q);
    conditions.push(
      or(
        like(transactions.note, pattern),
        like(categories.name, pattern),
        like(paymentMethods.name, pattern),
        sql`exists (select 1 from ${transactionTags} inner join ${tags} on ${tags.id} = ${transactionTags.tagId} where ${transactionTags.transactionId} = ${transactions.id} and ${tags.name} like ${pattern} escape '\\')`,
        amount ? eq(transactions.amountMinor, amount) : undefined,
      ),
    );
  }
  return and(...conditions);
}

export interface TransactionRow {
  id: number;
  date: string;
  kind: TxnKind;
  amountMinor: number;
  currency: Currency;
  fxRateMicro: number;
  note: string | null;
  fromRecurring: boolean;
  category: { id: number; name: string; color: string; icon: string; archived: boolean };
  paymentMethod: { id: number; name: string } | null;
  tags: { id: number; name: string }[];
}

export interface Totals {
  count: number;
  income: Record<Currency, number>;
  expense: Record<Currency, number>;
}

export interface TransactionPage {
  rows: TransactionRow[];
  totals: Totals;
  page: number;
  pageCount: number;
}

export function listTransactions(db: Db, f: TransactionFilters, pageSize = PAGE_SIZE): TransactionPage {
  const where = whereClause(f);
  const base = () =>
    db
      .select({
        id: transactions.id,
        date: transactions.date,
        kind: transactions.kind,
        amountMinor: transactions.amountMinor,
        currency: transactions.currency,
        fxRateMicro: transactions.fxRateMicro,
        note: transactions.note,
        fromRecurring: transactions.fromRecurring,
        category: {
          id: categories.id,
          name: categories.name,
          color: categories.color,
          icon: categories.icon,
          archived: categories.archived,
        },
        paymentMethodId: paymentMethods.id,
        paymentMethodName: paymentMethods.name,
      })
      .from(transactions)
      .innerJoin(categories, eq(categories.id, transactions.categoryId))
      .leftJoin(paymentMethods, eq(paymentMethods.id, transactions.paymentMethodId))
      .where(where);

  // Totals cover every match, not just this page. Each row converts at its own date's rate.
  const all = base().all();
  const totals = computeTotals(all);
  const pageCount = Math.max(1, Math.ceil(all.length / pageSize));
  const page = Math.min(f.page, pageCount);

  const pageRows = base()
    .orderBy(desc(transactions.date), desc(transactions.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .all();
  const tagMap = tagsFor(
    db,
    pageRows.map((r) => r.id),
  );

  return {
    rows: pageRows.map(({ paymentMethodId, paymentMethodName, ...r }) => ({
      ...r,
      paymentMethod:
        paymentMethodId === null || paymentMethodName === null
          ? null
          : { id: paymentMethodId, name: paymentMethodName },
      tags: tagMap.get(r.id) ?? [],
    })),
    totals,
    page,
    pageCount,
  };
}

export function computeTotals(
  rows: readonly { kind: TxnKind; amountMinor: number; currency: Currency; fxRateMicro: number }[],
): Totals {
  const pick = (kind: TxnKind, c: Currency) =>
    sumMinor(
      rows.filter((r) => r.kind === kind).map((r) => dualAmount(r.amountMinor, r.currency, r.fxRateMicro)[c]),
    );
  return {
    count: rows.length,
    income: { INR: pick("income", "INR"), USD: pick("income", "USD") },
    expense: { INR: pick("expense", "INR"), USD: pick("expense", "USD") },
  };
}
