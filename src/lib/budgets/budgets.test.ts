import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { categories, fxRates, transactions } from "@/db/schema";
import { setMonthUnlocked } from "@/lib/months";
import {
  budgetReport,
  buildBudgetReport,
  copyPreviousMonthBudgets,
  listBudgets,
  setMonthBudgets,
  spendByCategory,
  type ReportInput,
} from "./budgets";

const RATE = 100_000_000; // ₹100 per $1 keeps the arithmetic readable
const now = new Date("2026-10-15T12:00:00");

const cat = (id: number, name = `Cat ${id}`) => ({
  id,
  name,
  color: "#000000",
  icon: "circle",
  archived: false,
});

describe("buildBudgetReport", () => {
  const base: ReportInput = {
    ym: "2026-10",
    today: "2026-10-10",
    base: "INR",
    rate: RATE,
    categories: [cat(1, "Groceries"), cat(2, "Rent"), cat(3, "Fun"), cat(4, "Gifts")],
    budgets: [
      { categoryId: 1, amountMinor: 10_000_00, currency: "INR" },
      { categoryId: 2, amountMinor: 300_00, currency: "USD" },
      { categoryId: 3, amountMinor: 0, currency: "INR" },
    ],
    spending: [
      { categoryId: 1, amountMinor: 7_000_00, currency: "INR", fxRateMicro: RATE },
      // $10 at ₹90 → ₹900; per-transaction rates are kept.
      { categoryId: 1, amountMinor: 10_00, currency: "USD", fxRateMicro: 90_000_000 },
      { categoryId: 2, amountMinor: 310_00, currency: "USD", fxRateMicro: RATE },
      { categoryId: 4, amountMinor: 500_00, currency: "INR", fxRateMicro: RATE },
    ],
  };

  it("compares each budget with spending in the budget's own currency", () => {
    const r = buildBudgetReport(base);
    expect(
      r.lines.map((l) => [l.category.name, l.currency, l.budget, l.spent, l.remaining, l.state]),
    ).toEqual([
      ["Groceries", "INR", 10_000_00, 7_900_00, 2_100_00, "ok"],
      ["Rent", "USD", 300_00, 310_00, -10_00, "over"],
      ["Fun", "INR", 0, 0, 0, "ok"],
    ]);
    expect(r.lines[0].ratio).toBeCloseTo(0.79);
    expect(r.lines[2].ratio).toBeNull();
  });

  it("turns amber at 80%", () => {
    const r = buildBudgetReport({
      ...base,
      spending: [{ categoryId: 1, amountMinor: 8_000_00, currency: "INR", fxRateMicro: RATE }],
    });
    expect(r.lines[0].state).toBe("warn");
  });

  it("shows each line in the other currency as a straight conversion at the month's rate", () => {
    const [groceries, rent] = buildBudgetReport(base).lines;
    // ₹7,900 spent (incl. $10 bought at ₹90) → $79 at the month's ₹100.
    expect(groceries.other).toEqual({ currency: "USD", budget: 100_00, spent: 79_00, remaining: 21_00 });
    expect(rent.other).toEqual({
      currency: "INR",
      budget: 30_000_00,
      spent: 31_000_00,
      remaining: -1_000_00,
    });
  });

  it("never shows 'left' in one currency and 'over' in the other", () => {
    // Spent exactly the budget in rupees, partly via a dollar purchase at a different rate.
    const r = buildBudgetReport({
      ...base,
      rate: 95_180_000,
      budgets: [{ categoryId: 1, amountMinor: 32_000_00, currency: "INR" }],
      spending: [
        { categoryId: 1, amountMinor: 31_050_00, currency: "INR", fxRateMicro: 95_180_000 },
        { categoryId: 1, amountMinor: 10_00, currency: "USD", fxRateMicro: 95_000_000 },
      ],
    });
    const line = r.lines[0];
    expect(line.remaining).toBe(0);
    expect(line.other?.remaining).toBe(0);
    expect(r.totals.remaining).toEqual({ INR: 0, USD: 0 });
  });

  it("lists unbudgeted spending separately", () => {
    const r = buildBudgetReport(base);
    expect(r.unbudgeted).toEqual([{ category: cat(4, "Gifts"), spent: { INR: 500_00, USD: 5_00 } }]);
  });

  it("totals budgets across currencies in both currencies", () => {
    const { totals, state, secondary } = buildBudgetReport(base);
    expect(secondary).toBe("USD");
    // ₹10,000 + $300 (₹30,000) + ₹0
    expect(totals.budget).toEqual({ INR: 40_000_00, USD: 400_00 });
    // ₹7,900 + ₹31,000
    expect(totals.budgetedSpent.INR).toBe(38_900_00);
    expect(totals.remaining.INR).toBe(1_100_00);
    expect(totals.unbudgetedSpent.INR).toBe(500_00);
    expect(totals.allSpent.INR).toBe(39_400_00);
    expect(state).toBe("warn");
  });

  it("works out the pace for the current month", () => {
    const { pace } = buildBudgetReport(base);
    expect(pace).toEqual({
      elapsedDays: 10,
      totalDays: 31,
      expected: Math.round((40_000_00 * 10) / 31),
      projected: Math.round((38_900_00 * 31) / 10),
    });
  });

  it("has no overall state when nothing is budgeted, and needs no rate for one currency", () => {
    const r = buildBudgetReport({ ...base, rate: null, budgets: [], spending: base.spending.slice(0, 1) });
    expect(r.state).toBeNull();
    expect(r.secondary).toBeNull();
    expect(r.totals.allSpent.INR).toBe(7_000_00);
    expect(r.lines).toEqual([]);
    expect(
      buildBudgetReport({ ...base, rate: null, budgets: base.budgets.slice(0, 1), spending: [] }).lines[0]
        .other,
    ).toBeNull();
  });
});

describe("budgets in the database", () => {
  let db: AppDatabase;
  let groceries: number;
  let rent: number;
  let salary: number;

  beforeEach(() => {
    db = createTestDb();
    groceries = db
      .insert(categories)
      .values({ name: "Groceries", kind: "expense", sortOrder: 1 })
      .returning()
      .get().id;
    rent = db.insert(categories).values({ name: "Rent", kind: "expense", sortOrder: 0 }).returning().get().id;
    salary = db.insert(categories).values({ name: "Salary", kind: "income" }).returning().get().id;
    db.insert(fxRates).values({ date: "2026-10-01", usdInrMicro: RATE, source: "ecb", fetchedAt: now }).run();
  });

  const entry = (categoryId: number, amount: string, currency = "INR") => ({
    categoryId: String(categoryId),
    amount,
    currency,
  });

  it("sets, updates and clears budgets in one call", () => {
    setMonthBudgets(db, "2026-10", [entry(groceries, "12,000"), entry(rent, "250", "USD")], now);
    expect(listBudgets(db, "2026-10").map((b) => [b.categoryId, b.amountMinor, b.currency])).toEqual([
      [groceries, 12_000_00, "INR"],
      [rent, 250_00, "USD"],
    ]);
    setMonthBudgets(db, "2026-10", [entry(groceries, "0"), entry(rent, "")], now);
    expect(listBudgets(db, "2026-10").map((b) => [b.categoryId, b.amountMinor])).toEqual([[groceries, 0]]);
  });

  it("validates entries", () => {
    expect(() => setMonthBudgets(db, "2026-10", [entry(groceries, "abc")], now)).toThrow(
      "Groceries: enter an amount like 5000",
    );
    expect(() => setMonthBudgets(db, "2026-10", [entry(groceries, "-5")], now)).toThrow(/Groceries/);
    expect(() => setMonthBudgets(db, "2026-10", [entry(salary, "100")], now)).toThrow(
      /expense categories only/,
    );
    expect(() => setMonthBudgets(db, "2026-10", [entry(groceries, "1"), entry(groceries, "2")], now)).toThrow(
      /once/,
    );
    expect(() => setMonthBudgets(db, "2026-10", [entry(groceries, "1", "EUR")], now)).toThrow(/currency/);
    expect(() => setMonthBudgets(db, "2026-13", [], now)).toThrow(/Invalid month/);
  });

  it("is all-or-nothing", () => {
    expect(() =>
      setMonthBudgets(db, "2026-10", [entry(groceries, "100"), entry(rent, "oops")], now),
    ).toThrow();
    expect(listBudgets(db, "2026-10")).toEqual([]);
  });

  it("refuses new budgets for archived categories but can still edit existing ones", () => {
    setMonthBudgets(db, "2026-10", [entry(groceries, "100")], now);
    db.update(categories).set({ archived: true }).run();
    expect(() => setMonthBudgets(db, "2026-10", [entry(rent, "100")], now)).toThrow(/archived/);
    setMonthBudgets(db, "2026-10", [entry(groceries, "200")], now);
    expect(listBudgets(db, "2026-10")[0].amountMinor).toBe(200_00);
  });

  it("respects the month lock", () => {
    expect(() => setMonthBudgets(db, "2026-09", [entry(groceries, "100")], now)).toThrow(
      "September 2026 is locked",
    );
    setMonthUnlocked(db, "2026-09", true);
    setMonthBudgets(db, "2026-09", [entry(groceries, "100")], now);
    setMonthUnlocked(db, "2026-09", false);
    expect(() => copyPreviousMonthBudgets(db, "2026-09", now)).toThrow(/locked/);
  });

  it("copies last month's budgets without overwriting or reviving archived categories", () => {
    setMonthUnlocked(db, "2026-09", true);
    setMonthBudgets(db, "2026-09", [entry(groceries, "100"), entry(rent, "50", "USD")], now);
    const archived = db.insert(categories).values({ name: "Old", kind: "expense" }).returning().get().id;
    setMonthBudgets(db, "2026-09", [entry(archived, "1")], now);
    db.update(categories).set({ archived: true }).where(eq(categories.id, archived)).run();

    setMonthBudgets(db, "2026-10", [entry(groceries, "999")], now);
    expect(copyPreviousMonthBudgets(db, "2026-10", now)).toBe(1);
    expect(listBudgets(db, "2026-10").map((b) => [b.categoryId, b.amountMinor, b.currency])).toEqual([
      [groceries, 999_00, "INR"],
      [rent, 50_00, "USD"],
    ]);
    expect(copyPreviousMonthBudgets(db, "2026-10", now)).toBe(0);
    expect(() => copyPreviousMonthBudgets(db, "2026-12", now)).toThrow(
      "November 2026 has no budgets to copy",
    );
  });

  it("builds a month report from stored data", () => {
    setMonthBudgets(db, "2026-10", [entry(groceries, "1000")], now);
    const add = (
      date: string,
      categoryId: number,
      amountMinor: number,
      kind: "expense" | "income" = "expense",
    ) =>
      db
        .insert(transactions)
        .values({ date, kind, amountMinor, currency: "INR", fxRateMicro: RATE, categoryId })
        .run();
    add("2026-10-02", groceries, 600_00);
    add("2026-10-31", groceries, 250_00);
    add("2026-11-01", groceries, 999_00); // next month
    add("2026-10-05", rent, 20_000_00); // unbudgeted
    add("2026-10-05", salary, 50_000_00, "income"); // not spending

    const r = budgetReport(db, "2026-10", { base: "INR", today: "2026-10-15" });
    expect(r.lines).toMatchObject([{ category: { name: "Groceries" }, spent: 850_00, state: "warn" }]);
    expect(r.unbudgeted).toMatchObject([{ category: { name: "Rent" }, spent: { INR: 20_000_00 } }]);
    expect(r.totals.allSpent.INR).toBe(20_850_00);
  });
});

describe("spendByCategory", () => {
  it("sums a month's expenses per category in both currencies", () => {
    const db = createTestDb();
    const c = db.insert(categories).values({ name: "Food", kind: "expense" }).returning().get().id;
    db.insert(transactions)
      .values([
        {
          date: "2026-09-01",
          kind: "expense",
          amountMinor: 100_00,
          currency: "INR",
          fxRateMicro: RATE,
          categoryId: c,
        },
        {
          date: "2026-09-30",
          kind: "expense",
          amountMinor: 2_00,
          currency: "USD",
          fxRateMicro: RATE,
          categoryId: c,
        },
        {
          date: "2026-10-01",
          kind: "expense",
          amountMinor: 999_00,
          currency: "INR",
          fxRateMicro: RATE,
          categoryId: c,
        },
      ])
      .run();
    expect(spendByCategory(db, "2026-09").get(c)).toEqual({ INR: 300_00, USD: 3_00 });
  });
});
