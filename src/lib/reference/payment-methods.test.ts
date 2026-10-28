import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { categories, transactions } from "@/db/schema";
import {
  DEFAULT_PAYMENT_METHODS,
  addDefaultPaymentMethods,
  createPaymentMethod,
  deletePaymentMethod,
  listPaymentMethods,
  listPaymentMethodsWithUsage,
  renamePaymentMethod,
  setPaymentMethodArchived,
} from "./payment-methods";

let db: AppDatabase;
beforeEach(() => {
  db = createTestDb();
});

describe("payment methods", () => {
  it("creates, renames and rejects duplicates ignoring case", () => {
    const upi = createPaymentMethod(db, { name: " UPI " });
    expect(upi.name).toBe("UPI");
    expect(() => createPaymentMethod(db, { name: "upi" })).toThrow(/already/);
    expect(() => createPaymentMethod(db, { name: "" })).toThrow(/required/);
    createPaymentMethod(db, { name: "Cash" });
    expect(() => renamePaymentMethod(db, upi.id, { name: "cash" })).toThrow(/already/);
    expect(renamePaymentMethod(db, upi.id, { name: "UPI (GPay)" }).name).toBe("UPI (GPay)");
  });

  it("archives, and only deletes when unused", () => {
    const card = createPaymentMethod(db, { name: "Card" });
    const cash = createPaymentMethod(db, { name: "Cash" });
    const cat = db.insert(categories).values({ name: "Food", kind: "expense" }).returning().get();
    db.insert(transactions)
      .values({
        date: "2026-10-01",
        kind: "expense",
        amountMinor: 100,
        currency: "INR",
        fxRateMicro: 1,
        categoryId: cat.id,
        paymentMethodId: card.id,
      })
      .run();

    expect(() => deletePaymentMethod(db, card.id)).toThrow(/Archive it instead/);
    setPaymentMethodArchived(db, card.id, true);
    expect(listPaymentMethodsWithUsage(db).find((m) => m.id === card.id)).toMatchObject({
      archived: true,
      transactionCount: 1,
    });
    deletePaymentMethod(db, cash.id);
    expect(listPaymentMethods(db).map((m) => m.name)).toEqual(["Card"]);
    expect(() => deletePaymentMethod(db, cash.id)).toThrow(/no longer exists/);
  });

  it("adds defaults once", () => {
    expect(addDefaultPaymentMethods(db)).toBe(DEFAULT_PAYMENT_METHODS.length);
    expect(addDefaultPaymentMethods(db)).toBe(0);
  });
});
