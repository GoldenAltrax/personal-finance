import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { categories, paymentMethods } from "@/db/schema";
import { setMonthUnlocked } from "@/lib/months";
import { filtersToQuery, parseFilters, type TransactionFilters } from "./filters";
import { listTransactions } from "./list";
import { createTransaction } from "./transactions";

let db: AppDatabase;
let food: number;
let rent: number;
let salary: number;
let card: number;
const deps = { rateFor: async () => 100_000_000, now: new Date("2026-10-15T12:00:00") };

const filters = (f: Partial<TransactionFilters> = {}): TransactionFilters => ({
  month: "all",
  page: 1,
  ...f,
});

beforeEach(async () => {
  db = createTestDb();
  food = db.insert(categories).values({ name: "Food & dining", kind: "expense" }).returning().get().id;
  rent = db.insert(categories).values({ name: "Rent", kind: "expense" }).returning().get().id;
  salary = db.insert(categories).values({ name: "Salary", kind: "income" }).returning().get().id;
  card = db.insert(paymentMethods).values({ name: "HDFC card" }).returning().get().id;
  setMonthUnlocked(db, "2026-09", true);

  const add = (o: Record<string, string>) =>
    createTransaction(
      db,
      { kind: "expense", currency: "INR", paymentMethodId: "", tags: "", note: "", fxRate: "", ...o },
      deps,
    );
  await add({ date: "2026-09-30", amount: "25000", categoryId: String(rent), note: "September rent" });
  await add({
    date: "2026-10-02",
    amount: "450",
    categoryId: String(food),
    tags: "Goa trip",
    paymentMethodId: String(card),
  });
  await add({
    date: "2026-10-03",
    amount: "12",
    currency: "USD",
    categoryId: String(food),
    note: "50% off_deal",
  });
  await add({ date: "2026-10-01", amount: "1,00,000", kind: "income", categoryId: String(salary) });
});

const notes = (f: Partial<TransactionFilters>) =>
  listTransactions(db, filters(f)).rows.map((r) => r.note ?? r.category.name);

describe("listTransactions", () => {
  it("orders newest first and converts totals at each row's rate", () => {
    const page = listTransactions(db, filters());
    expect(page.rows.map((r) => r.date)).toEqual(["2026-10-03", "2026-10-02", "2026-10-01", "2026-09-30"]);
    expect(page.totals).toEqual({
      count: 4,
      income: { INR: 1_00_000_00, USD: 1000_00 },
      // ₹25,000 + ₹450 + $12 (= ₹1,200 at 100)
      expense: { INR: 26_650_00, USD: 266_50 },
    });
  });

  it("includes category, payment method and tags", () => {
    const row = listTransactions(db, filters({ month: "2026-10", kind: "expense" })).rows[1];
    expect(row).toMatchObject({
      category: { name: "Food & dining" },
      paymentMethod: { id: card, name: "HDFC card" },
      tags: [{ name: "Goa trip" }],
    });
  });

  it("filters by month, kind, category, method and tag", () => {
    expect(notes({ month: "2026-09" })).toEqual(["September rent"]);
    expect(notes({ kind: "income" })).toEqual(["Salary"]);
    expect(notes({ category: food })).toHaveLength(2);
    expect(notes({ method: card })).toEqual(["Food & dining"]);
    expect(notes({ method: "none" })).toHaveLength(3);
    const tagId = listTransactions(db, filters()).rows[1].tags[0].id;
    expect(notes({ tag: tagId })).toEqual(["Food & dining"]);
  });

  it("searches notes, category, method and tag names, and exact amounts", () => {
    expect(notes({ q: "RENT" })).toEqual(["September rent"]);
    expect(notes({ q: "dining" })).toHaveLength(2);
    expect(notes({ q: "hdfc" })).toEqual(["Food & dining"]);
    expect(notes({ q: "goa" })).toEqual(["Food & dining"]);
    expect(notes({ q: "450" })).toEqual(["Food & dining"]);
    expect(notes({ q: "1,00,000" })).toEqual(["Salary"]);
  });

  it("treats % and _ in a search literally", () => {
    expect(notes({ q: "50%" })).toEqual(["50% off_deal"]);
    expect(notes({ q: "off_" })).toEqual(["50% off_deal"]);
    expect(notes({ q: "%" })).toEqual(["50% off_deal"]);
    // Unescaped, "o_f" would match "off" in the note.
    expect(notes({ q: "o_f" })).toEqual([]);
  });

  it("pages results and clamps an out-of-range page", () => {
    const p2 = listTransactions(db, filters({ page: 2 }), 3);
    expect(p2).toMatchObject({ page: 2, pageCount: 2 });
    expect(p2.rows).toHaveLength(1);
    expect(p2.totals.count).toBe(4);
    expect(listTransactions(db, filters({ page: 99 }), 3).page).toBe(2);
  });
});

describe("parseFilters", () => {
  it("defaults to the current month and ignores junk", () => {
    expect(parseFilters({}, "2026-10")).toEqual({ month: "2026-10", page: 1 });
    expect(
      parseFilters(
        { month: "2026-13", kind: "transfer", category: "-1", method: "x", tag: "1.5", page: "0", q: "  " },
        "2026-10",
      ),
    ).toEqual({ month: "2026-10", page: 1 });
  });

  it("parses valid values and takes the first of repeated params", () => {
    expect(
      parseFilters(
        {
          month: "all",
          kind: "income",
          category: "3",
          method: "none",
          tag: "7",
          page: "2",
          q: [" rent ", "x"],
        },
        "2026-10",
      ),
    ).toEqual({ month: "all", kind: "income", category: 3, method: "none", tag: 7, page: 2, q: "rent" });
  });

  it("round-trips through a query string, dropping defaults", () => {
    expect(filtersToQuery({ month: "2026-10", page: 1 }, "2026-10")).toBe("");
    const query = filtersToQuery({ month: "all", q: "a&b", method: "none", page: 3 }, "2026-10");
    expect(query).toBe("?month=all&q=a%26b&method=none&page=3");
    expect(parseFilters(Object.fromEntries(new URLSearchParams(query)), "2026-10")).toEqual({
      month: "all",
      q: "a&b",
      method: "none",
      page: 3,
    });
  });
});
