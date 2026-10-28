/** Payment methods (cash, UPI, cards…). Like categories, a method in use can be archived but not deleted. */
import { asc, count, eq, ne, sql, and } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { paymentMethods, recurringRules, transactions } from "@/db/schema";
import { UserError, parseInput } from "@/lib/errors";

export const PAYMENT_METHOD_NAME_MAX = 40;

export const paymentMethodSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(PAYMENT_METHOD_NAME_MAX, `Name must be at most ${PAYMENT_METHOD_NAME_MAX} characters.`),
});

export type PaymentMethod = typeof paymentMethods.$inferSelect;
export type PaymentMethodWithUsage = PaymentMethod & { transactionCount: number; ruleCount: number };

export function listPaymentMethods(db: Db): PaymentMethod[] {
  return db.select().from(paymentMethods).orderBy(asc(paymentMethods.name)).all();
}

export function listPaymentMethodsWithUsage(db: Db): PaymentMethodWithUsage[] {
  const txnCounts = new Map(
    db
      .select({ id: transactions.paymentMethodId, n: count() })
      .from(transactions)
      .groupBy(transactions.paymentMethodId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  const ruleCounts = new Map(
    db
      .select({ id: recurringRules.paymentMethodId, n: count() })
      .from(recurringRules)
      .groupBy(recurringRules.paymentMethodId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  return listPaymentMethods(db).map((m) => ({
    ...m,
    transactionCount: txnCounts.get(m.id) ?? 0,
    ruleCount: ruleCounts.get(m.id) ?? 0,
  }));
}

function getPaymentMethod(db: Db, id: number): PaymentMethod {
  const row = db.select().from(paymentMethods).where(eq(paymentMethods.id, id)).get();
  if (!row) throw new UserError("That payment method no longer exists.");
  return row;
}

function assertNameFree(db: Db, name: string, exceptId?: number) {
  const clash = db
    .select({ id: paymentMethods.id })
    .from(paymentMethods)
    .where(
      and(
        sql`lower(${paymentMethods.name}) = lower(${name})`,
        exceptId === undefined ? undefined : ne(paymentMethods.id, exceptId),
      ),
    )
    .get();
  if (clash) throw new UserError(`There's already a payment method called "${name}".`);
}

export function createPaymentMethod(db: Db, input: unknown): PaymentMethod {
  const { name } = parseInput(paymentMethodSchema, input);
  return db.transaction((tx) => {
    assertNameFree(tx, name);
    return tx.insert(paymentMethods).values({ name }).returning().get();
  });
}

export function renamePaymentMethod(db: Db, id: number, input: unknown): PaymentMethod {
  const { name } = parseInput(paymentMethodSchema, input);
  return db.transaction((tx) => {
    getPaymentMethod(tx, id);
    assertNameFree(tx, name, id);
    return tx.update(paymentMethods).set({ name }).where(eq(paymentMethods.id, id)).returning().get();
  });
}

export function setPaymentMethodArchived(db: Db, id: number, archived: boolean): void {
  getPaymentMethod(db, id);
  db.update(paymentMethods).set({ archived }).where(eq(paymentMethods.id, id)).run();
}

export function deletePaymentMethod(db: Db, id: number): void {
  db.transaction((tx) => {
    getPaymentMethod(tx, id);
    const used =
      (tx.select({ n: count() }).from(transactions).where(eq(transactions.paymentMethodId, id)).get()?.n ??
        0) +
      (tx.select({ n: count() }).from(recurringRules).where(eq(recurringRules.paymentMethodId, id)).get()
        ?.n ?? 0);
    if (used > 0) {
      throw new UserError("This payment method is in use. Archive it instead to keep your history.");
    }
    tx.delete(paymentMethods).where(eq(paymentMethods.id, id)).run();
  });
}

export const DEFAULT_PAYMENT_METHODS = ["Cash", "UPI", "Debit card", "Credit card", "Bank transfer"];

export function addDefaultPaymentMethods(db: Db): number {
  return db.transaction((tx) => {
    const have = new Set(listPaymentMethods(tx).map((m) => m.name.toLowerCase()));
    const missing = DEFAULT_PAYMENT_METHODS.filter((n) => !have.has(n.toLowerCase()));
    for (const name of missing) createPaymentMethod(tx, { name });
    return missing.length;
  });
}
