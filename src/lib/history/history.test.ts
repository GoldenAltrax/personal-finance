import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { budgets, categories, fxRates, transactions } from "@/db/schema";
import { setMonthUnlocked } from "@/lib/months";
import {
  coveredMonths,
  loadYearMonths,
  loadYearSummary,
  parseYear,
  yearMonthsList,
  yearsWithData,
} from "./history";

const RATE = 100_000_000; // ₹100 per $1
const today = "2026-10-15";

describe("helpers", () => {
  it("parses years strictly", () => {
    expect(parseYear("2026")).toBe(2026);
    for (const bad of ["26", "20260", "abcd", "1969", "2201", undefined, ["2026"]])
      expect(parseYear(bad)).toBeNull();
  });

  it("lists a year's months and how many have happened", () => {
    expect(yearMonthsList(2026)).toHaveLength(12);
    expect(yearMonthsList(2026)[0]).toBe("2026-01");
    expect(coveredMonths(2025, today)).toBe(12);
    expect(coveredMonths(2026, today)).toBe(10);
    expect(coveredMonths(2027, today)).toBe(0);
  });
});

describe("with data", () => {
  let db: AppDatabase;
  let food: number;
  let rent: number;
  let pay: number;

  const add = (
    date: string,
    categoryId: number,
    amountMinor: number,
    kind: "income" | "expense" = "expense",
    currency: "INR" | "USD" = "INR",
  ) =>
    db
      .insert(transactions)
      .values({ date, kind, categoryId, amountMinor, currency, fxRateMicro: RATE })
      .run();
  const budget = (ym: string, categoryId: number, amountMinor: number) =>
    db.insert(budgets).values({ ym, categoryId, amountMinor, currency: "INR" }).run();

  // Month locks follow the real clock, so hold it at `today` or these tests expire when the month ends.
  afterEach(() => void vi.useRealTimers());

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${today}T12:00:00Z`) });
    db = createTestDb();
    food = db
      .insert(categories)
      .values({ name: "Food", kind: "expense", color: "#22c55e" })
      .returning()
      .get().id;
    rent = db.insert(categories).values({ name: "Rent", kind: "expense" }).returning().get().id;
    pay = db.insert(categories).values({ name: "Pay", kind: "income" }).returning().get().id;
    db.insert(fxRates)
      .values({ date: "2024-01-01", usdInrMicro: RATE, source: "manual", fetchedAt: new Date() })
      .run();

    // 2025: Jan–Dec, including November–December which fall outside this year's comparison window.
    add("2025-03-01", pay, 100_000_00, "income");
    add("2025-03-02", food, 4_000_00);
    add("2025-11-02", food, 9_999_00);
    // 2026
    add("2026-01-01", pay, 120_000_00, "income");
    add("2026-01-05", food, 5_000_00);
    add("2026-01-06", rent, 20_000_00);
    add("2026-02-05", food, 3_000_00);
    add("2026-02-06", food, 50_00, "expense", "USD"); // $50 = ₹5,000
    add("2026-10-01", pay, 120_000_00, "income");
    budget("2026-01", food, 4_000_00); // over
    budget("2026-02", food, 9_000_00); // within, at 89% (amber)
    budget("2027-01", food, 1);
  });

  it("finds years with transactions or budgets, newest first", () => {
    expect(yearsWithData(db)).toEqual([2027, 2026, 2025]);
  });

  it("summarises each month of a year", () => {
    setMonthUnlocked(db, "2026-02", true);
    const months = loadYearMonths(db, 2026, { base: "INR", today });
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({
      ym: "2026-01",
      status: "past",
      locked: true,
      count: 3,
      income: { INR: 120_000_00 },
      expense: { INR: 25_000_00 },
      net: { INR: 95_000_00 },
      budgetState: "over",
    });
    expect(months[1]).toMatchObject({
      locked: false,
      expense: { INR: 8_000_00, USD: 80_00 },
      budgetState: "warn",
    });
    expect(months[9]).toMatchObject({ status: "current", locked: false });
    expect(months[11]).toMatchObject({ status: "future", count: 0, budgetState: null });
  });

  it("builds the yearly summary", () => {
    const s = loadYearSummary(db, 2026, { base: "INR", cur: "INR", today });
    expect(s.covered).toBe(10);
    expect(s.totals).toEqual({
      income: { INR: 240_000_00, USD: 2400_00 },
      expense: { INR: 33_000_00, USD: 330_00 },
      saved: { INR: 207_000_00, USD: 2070_00 },
    });
    expect(s.savingsRate).toBeCloseTo(207 / 240);
    expect(s.monthlyAverage.INR).toBe(3_300_00);
    // Previous year compared over Jan–Oct only: November's ₹9,999 is left out.
    expect(s.previous).toMatchObject({
      income: { INR: 100_000_00 },
      expense: { INR: 4_000_00 },
      hasData: true,
    });
    expect(s.expenseByCategory.map((c) => [c.category.name, c.total.INR, c.previous.INR])).toEqual([
      ["Rent", 20_000_00, 0],
      ["Food", 13_000_00, 4_000_00],
    ]);
    expect(s.incomeByCategory.map((c) => c.category.name)).toEqual(["Pay"]);
    expect(s.budgetRecord).toEqual({
      categories: [{ category: expect.objectContaining({ name: "Food" }), budgeted: 2, over: 1 }],
      budgetedMonths: 2,
      withinMonths: 1,
    });
    expect(s.largest.map((r) => [r.category.name, r.value.INR])).toEqual([
      ["Rent", 20_000_00],
      ["Food", 5_000_00],
      ["Food", 5_000_00],
      ["Food", 3_000_00],
    ]);
  });

  it("ranks by the viewing currency", () => {
    const s = loadYearSummary(db, 2026, { base: "INR", cur: "USD", today });
    expect(s.totals.expense.USD).toBe(330_00);
    expect(s.largest[0].value.USD).toBe(200_00);
  });

  it("handles a year without data", () => {
    const s = loadYearSummary(db, 2020, { base: "INR", cur: "INR", today });
    expect(s.totals.expense.INR).toBe(0);
    expect(s.savingsRate).toBeNull();
    expect(s.previous.hasData).toBe(false);
    expect(s.expenseByCategory).toEqual([]);
    expect(s.largest).toEqual([]);
  });
});
