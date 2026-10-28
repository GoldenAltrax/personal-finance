import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { budgets, categories, transactions } from "@/db/schema";
import { UserError } from "@/lib/errors";
import {
  DEFAULT_CATEGORIES,
  addDefaultCategories,
  createCategory,
  deleteCategory,
  listCategories,
  listCategoriesWithUsage,
  moveCategory,
  setCategoryArchived,
  updateCategory,
} from "./categories";

let db: AppDatabase;
beforeEach(() => {
  db = createTestDb();
});

const groceries = { name: "Groceries", kind: "expense", color: "#22c55e", icon: "shopping-cart" };

function addTxn(categoryId: number) {
  db.insert(transactions)
    .values({
      date: "2026-10-01",
      kind: "expense",
      amountMinor: 100,
      currency: "INR",
      fxRateMicro: 1,
      categoryId,
    })
    .run();
}

describe("createCategory", () => {
  it("creates with trimmed name, lowercased colour and next sort order", () => {
    const a = createCategory(db, { ...groceries, name: "  Groceries ", color: "#22C55E" });
    expect(a).toMatchObject({ name: "Groceries", color: "#22c55e", sortOrder: 0, archived: false });
    expect(createCategory(db, { ...groceries, name: "Rent" }).sortOrder).toBe(1);
    // Sort order is per kind.
    expect(createCategory(db, { ...groceries, name: "Salary", kind: "income" }).sortOrder).toBe(0);
  });

  it("rejects duplicates ignoring case, but allows the same name for the other kind", () => {
    createCategory(db, groceries);
    expect(() => createCategory(db, { ...groceries, name: "GROCERIES" })).toThrow(/already/);
    expect(createCategory(db, { ...groceries, kind: "income" }).kind).toBe("income");
  });

  it.each([
    [{ ...groceries, name: "" }, /required/],
    [{ ...groceries, name: "x".repeat(41) }, /at most 40/],
    [{ ...groceries, color: "red" }, /colour/],
    [{ ...groceries, color: "#22c55e; background:url(x)" }, /colour/],
    [{ ...groceries, icon: "not-an-icon" }, /icon/],
    [{ ...groceries, kind: "transfer" }, /expense or income/],
    [null, /./],
  ])("rejects invalid input %#", (input, message) => {
    expect(() => createCategory(db, input)).toThrow(UserError);
    expect(() => createCategory(db, input)).toThrow(message);
    expect(listCategories(db)).toHaveLength(0);
  });
});

describe("updateCategory", () => {
  it("updates name, colour and icon but never the kind", () => {
    const c = createCategory(db, groceries);
    const u = updateCategory(db, c.id, { name: "Food", color: "#ef4444", icon: "pizza", kind: "income" });
    expect(u).toMatchObject({ name: "Food", color: "#ef4444", icon: "pizza", kind: "expense" });
  });

  it("allows a case-only rename of itself but not a clash with another", () => {
    const c = createCategory(db, groceries);
    createCategory(db, { ...groceries, name: "Rent" });
    expect(updateCategory(db, c.id, { ...groceries, name: "groceries" }).name).toBe("groceries");
    expect(() => updateCategory(db, c.id, { ...groceries, name: "rent" })).toThrow(/already/);
  });

  it("fails cleanly for a missing id", () => {
    expect(() => updateCategory(db, 999, groceries)).toThrow(/no longer exists/);
  });
});

describe("archive and delete", () => {
  it("archives and restores", () => {
    const c = createCategory(db, groceries);
    setCategoryArchived(db, c.id, true);
    expect(listCategories(db)[0].archived).toBe(true);
    setCategoryArchived(db, c.id, false);
    expect(listCategories(db)[0].archived).toBe(false);
  });

  it("deletes an unused category along with its budgets", () => {
    const c = createCategory(db, groceries);
    db.insert(budgets).values({ ym: "2026-10", categoryId: c.id, amountMinor: 500, currency: "INR" }).run();
    deleteCategory(db, c.id);
    expect(listCategories(db)).toHaveLength(0);
    expect(db.select().from(budgets).all()).toHaveLength(0);
  });

  it("refuses to delete a category with transactions", () => {
    const c = createCategory(db, groceries);
    addTxn(c.id);
    expect(() => deleteCategory(db, c.id)).toThrow(/Archive it instead/);
    expect(db.select().from(categories).all()).toHaveLength(1);
    expect(listCategoriesWithUsage(db)[0].transactionCount).toBe(1);
  });
});

describe("moveCategory", () => {
  const names = () =>
    listCategories(db)
      .filter((c) => c.kind === "expense")
      .map((c) => c.name);

  it("swaps with the neighbour and stops at the ends", () => {
    const [a, , c] = ["A", "B", "C"].map((name) => createCategory(db, { ...groceries, name }));
    createCategory(db, { ...groceries, name: "Z", kind: "income" });
    moveCategory(db, c.id, "up");
    expect(names()).toEqual(["A", "C", "B"]);
    moveCategory(db, a.id, "up");
    expect(names()).toEqual(["A", "C", "B"]);
    moveCategory(db, a.id, "down");
    expect(names()).toEqual(["C", "A", "B"]);
    moveCategory(db, c.id, "down");
    moveCategory(db, c.id, "down");
    moveCategory(db, c.id, "down");
    expect(names()).toEqual(["A", "B", "C"]);
    expect(listCategories(db).find((x) => x.kind === "income")?.sortOrder).toBe(0);
  });
});

describe("addDefaultCategories", () => {
  it("adds the suggestions once, skipping names that already exist", () => {
    createCategory(db, { ...groceries, name: "groceries" });
    expect(addDefaultCategories(db)).toBe(DEFAULT_CATEGORIES.length - 1);
    expect(addDefaultCategories(db)).toBe(0);
    expect(listCategories(db)).toHaveLength(DEFAULT_CATEGORIES.length);
  });
});
