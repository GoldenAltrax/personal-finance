import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "./client";
import { budgets, categories, sessions, transactions, transactionTags, tags, users } from "./schema";

let db: AppDatabase;
let groceries: number;

const txn = (overrides: Partial<typeof transactions.$inferInsert> = {}) => ({
  date: "2026-10-01",
  kind: "expense" as const,
  amountMinor: 50000,
  currency: "INR" as const,
  fxRateMicro: 95_180_000,
  categoryId: groceries,
  ...overrides,
});

beforeEach(() => {
  db = createTestDb();
  [{ id: groceries }] = db
    .insert(categories)
    .values({ name: "Groceries", kind: "expense" })
    .returning({ id: categories.id })
    .all();
});

describe("schema", () => {
  it("applies migrations and enforces foreign keys", () => {
    expect(db.$client.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(() =>
      db
        .insert(transactions)
        .values(txn({ categoryId: 9999 }))
        .run(),
    ).toThrow(/FOREIGN KEY/);
  });

  it("stores money as integers and defaults timestamps to integer ms", () => {
    db.insert(transactions).values(txn()).run();
    const row = db.$client
      .prepare("select amount_minor, typeof(amount_minor) t, typeof(created_at) c from transactions")
      .get() as { amount_minor: number; t: string; c: string };
    expect(row).toEqual({ amount_minor: 50000, t: "integer", c: "integer" });
    const [t] = db.select().from(transactions).all();
    expect(t.createdAt).toBeInstanceOf(Date);
    expect(Math.abs(t.createdAt.getTime() - Date.now())).toBeLessThan(5000);
  });

  it("rejects invalid money, currency and kind values", () => {
    expect(() =>
      db
        .insert(transactions)
        .values(txn({ amountMinor: 0 }))
        .run(),
    ).toThrow(/CHECK/);
    expect(() =>
      db
        .insert(transactions)
        .values(txn({ amountMinor: -5 }))
        .run(),
    ).toThrow(/CHECK/);
    expect(() =>
      db
        .insert(transactions)
        .values(txn({ currency: "EUR" as never }))
        .run(),
    ).toThrow(/CHECK/);
    expect(() =>
      db
        .insert(transactions)
        .values(txn({ kind: "transfer" as never }))
        .run(),
    ).toThrow(/CHECK/);
    expect(() =>
      db
        .insert(transactions)
        .values(txn({ fxRateMicro: 0 }))
        .run(),
    ).toThrow(/CHECK/);
  });

  it("allows one budget per category per month", () => {
    const b = { ym: "2026-10", categoryId: groceries, amountMinor: 1000000, currency: "INR" as const };
    db.insert(budgets).values(b).run();
    expect(() => db.insert(budgets).values(b).run()).toThrow(/UNIQUE/);
    db.insert(budgets)
      .values({ ...b, ym: "2026-11" })
      .run();
  });

  it("prevents deleting a category that still has transactions", () => {
    db.insert(transactions).values(txn()).run();
    expect(() => db.delete(categories).where(eq(categories.id, groceries)).run()).toThrow(/FOREIGN KEY/);
  });

  it("cascades tag links and sessions", () => {
    const [{ id: tId }] = db.insert(transactions).values(txn()).returning({ id: transactions.id }).all();
    const [{ id: tagId }] = db.insert(tags).values({ name: "trip" }).returning({ id: tags.id }).all();
    db.insert(transactionTags).values({ transactionId: tId, tagId }).run();
    db.delete(transactions).where(eq(transactions.id, tId)).run();
    expect(db.select().from(transactionTags).all()).toHaveLength(0);

    const [{ id: userId }] = db
      .insert(users)
      .values({ username: "me", passwordHash: "x" })
      .returning({ id: users.id })
      .all();
    const now = new Date();
    db.insert(sessions).values({ id: "h", userId, lastSeenAt: now, expiresAt: now }).run();
    db.delete(users).where(eq(users.id, userId)).run();
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });

  it("deduplicates imports and recurring postings", () => {
    db.insert(transactions)
      .values(txn({ importHash: "abc" }))
      .run();
    expect(() =>
      db
        .insert(transactions)
        .values(txn({ importHash: "abc" }))
        .run(),
    ).toThrow(/UNIQUE/);
    // Many manual transactions (NULL hash / NULL rule) on one date are fine.
    db.insert(transactions).values(txn()).run();
    db.insert(transactions).values(txn()).run();
  });
});
