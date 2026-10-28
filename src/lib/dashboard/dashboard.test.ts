import { describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import { budgets, categories, fxRates, transactions } from "@/db/schema";
import type { CategoryRef } from "@/lib/budgets/budgets";
import {
  categoryChanges,
  dailyPace,
  loadDashboard,
  monthTotals,
  monthlyTrend,
  savingsRate,
  spendingByCategory,
  spendingSlices,
  type TxnLite,
} from "./dashboard";

const RATE = 100_000_000; // ₹100 per $1
const t = (date: string, categoryId: number, amountMinor: number, extra: Partial<TxnLite> = {}): TxnLite => ({
  date,
  kind: "expense",
  categoryId,
  amountMinor,
  currency: "INR",
  fxRateMicro: RATE,
  ...extra,
});
const ref = (id: number, name = `Cat ${id}`): CategoryRef => ({
  id,
  name,
  color: "#000000",
  icon: "circle",
  archived: false,
});
const cats = new Map([1, 2, 3, 4, 5, 6, 7, 8].map((id) => [id, ref(id)]));

describe("monthTotals and savingsRate", () => {
  it("sums income and spending in both currencies", () => {
    const totals = monthTotals([
      t("2026-10-01", 9, 100_000_00, { kind: "income" }),
      t("2026-10-02", 1, 30_000_00),
      t("2026-10-03", 1, 50_00, { currency: "USD" }),
    ]);
    expect(totals).toEqual({
      income: { INR: 100_000_00, USD: 1000_00 },
      expense: { INR: 35_000_00, USD: 350_00 },
    });
  });

  it("computes the savings rate, including negative and no-income months", () => {
    expect(savingsRate(100, 75)).toBe(0.25);
    expect(savingsRate(100, 150)).toBe(-0.5);
    expect(savingsRate(0, 10)).toBeNull();
  });
});

describe("monthlyTrend", () => {
  it("has one entry per month, oldest first, including empty months", () => {
    const trend = monthlyTrend(
      [t("2026-08-15", 1, 100), t("2026-10-01", 1, 50, { kind: "income" }), t("2026-07-31", 1, 999)],
      ["2026-08", "2026-09", "2026-10"],
    );
    expect(trend.map((m) => [m.ym, m.income.INR, m.expense.INR])).toEqual([
      ["2026-08", 0, 100],
      ["2026-09", 0, 0],
      ["2026-10", 50, 0],
    ]);
  });
});

describe("spendingSlices", () => {
  it("returns nothing when nothing was spent", () => {
    expect(spendingSlices(new Map(), cats, "INR")).toEqual([]);
  });

  it("orders by amount and keeps every category when there are six or fewer", () => {
    const by = spendingByCategory([
      t("2026-10-01", 1, 100),
      t("2026-10-01", 2, 300),
      t("2026-10-02", 1, 100),
    ]);
    const slices = spendingSlices(by, cats, "INR");
    expect(slices.map((s) => [s.category?.id, s.spent.INR, s.share])).toEqual([
      [2, 300, 0.6],
      [1, 200, 0.4],
    ]);
  });

  it("folds the tail into Other so there are at most six slices", () => {
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => t("2026-10-01", id, id * 100));
    const slices = spendingSlices(spendingByCategory(rows), cats, "INR");
    expect(slices).toHaveLength(6);
    expect(slices.slice(0, 5).map((s) => s.category?.id)).toEqual([8, 7, 6, 5, 4]);
    expect(slices[5]).toMatchObject({ category: null, spent: { INR: 600 } }); // 3 + 2 + 1
    expect(slices.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
  });

  it("ignores income", () => {
    expect(spendingByCategory([t("2026-10-01", 1, 100, { kind: "income" })]).size).toBe(0);
  });
});

describe("categoryChanges", () => {
  it("lists every category spent in either month, biggest move first", () => {
    const now = spendingByCategory([t("2026-10-01", 1, 500), t("2026-10-01", 2, 100)]);
    const before = spendingByCategory([t("2026-09-01", 1, 400), t("2026-09-01", 3, 300)]);
    const changes = categoryChanges(now, before, cats, "INR");
    expect(changes.map((c) => [c.category.id, c.change.INR, c.pct])).toEqual([
      [3, -300, -1],
      [1, 100, 0.25],
      [2, 100, null], // new this month: no percentage
    ]);
  });
});

describe("dailyPace", () => {
  it("accumulates spending day by day up to today against an even budget line", () => {
    const pace = dailyPace(
      [t("2026-11-01", 1, 100), t("2026-11-03", 1, 50), t("2026-11-03", 2, 25, { kind: "income" })],
      "2026-11",
      "2026-11-03",
      "INR",
      3000,
    );
    expect(pace).toHaveLength(30);
    expect(pace.slice(0, 4)).toEqual([
      { day: 1, actual: 100, budget: 100 },
      { day: 2, actual: 100, budget: 200 },
      { day: 3, actual: 150, budget: 300 },
      { day: 4, actual: null, budget: 400 },
    ]);
    expect(pace.at(-1)).toEqual({ day: 30, actual: null, budget: 3000 });
  });

  it("has no budget line without budgets, and a full line for past months", () => {
    const pace = dailyPace([t("2026-09-30", 1, 7)], "2026-09", "2026-11-03", "INR", null);
    expect(pace.at(-1)).toEqual({ day: 30, actual: 7, budget: null });
  });
});

describe("loadDashboard", () => {
  it("pulls the month, last month, the 12-month trend and the budget together", () => {
    const db = createTestDb();
    const food = db.insert(categories).values({ name: "Food", kind: "expense" }).returning().get().id;
    const pay = db.insert(categories).values({ name: "Pay", kind: "income" }).returning().get().id;
    db.insert(fxRates)
      .values({ date: "2025-01-01", usdInrMicro: RATE, source: "manual", fetchedAt: new Date() })
      .run();
    db.insert(budgets)
      .values({ ym: "2026-10", categoryId: food, amountMinor: 3100_00, currency: "INR" })
      .run();
    const row = (date: string, kind: "income" | "expense", categoryId: number, amountMinor: number) => ({
      date,
      kind,
      categoryId,
      amountMinor,
      currency: "INR" as const,
      fxRateMicro: RATE,
    });
    db.insert(transactions)
      .values([
        row("2025-10-31", "expense", food, 1), // 12 months back: outside the window
        row("2025-11-01", "expense", food, 2),
        row("2026-09-10", "expense", food, 1000_00),
        row("2026-10-01", "income", pay, 50_000_00),
        row("2026-10-02", "expense", food, 1500_00),
      ])
      .run();

    const d = loadDashboard(db, "2026-10", { cur: "INR", base: "INR", today: "2026-10-10" });
    expect(d.trend).toHaveLength(12);
    expect(d.trend[0]).toMatchObject({ ym: "2025-11", expense: { INR: 2 } });
    expect(d.totals.expense.INR).toBe(1500_00);
    expect(d.previousTotals.expense.INR).toBe(1000_00);
    expect(d.slices).toMatchObject([{ category: { name: "Food" }, share: 1 }]);
    expect(d.changes).toMatchObject([{ category: { name: "Food" }, change: { INR: 500_00 }, pct: 0.5 }]);
    expect(d.pace[9]).toEqual({ day: 10, actual: 1500_00, budget: 1000_00 });
    expect(d.pace[10].actual).toBeNull();

    const usd = loadDashboard(db, "2026-10", { cur: "USD", base: "INR", today: "2026-10-10" });
    expect(usd.pace[9]).toEqual({ day: 10, actual: 15_00, budget: 10_00 });
  });
});
