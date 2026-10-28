import { describe, expect, it } from "vitest";
import { buildBudgetReport } from "@/lib/budgets/budgets";
import { createTestDb } from "@/test/db";
import { generateDemoData, seedDemoData } from "@/lib/demo/demo-data";
import type { GoalView } from "@/lib/goals/goals";
import { loadInsights } from "./insights";
import {
  aboveUsualThisMonth,
  busiestDay,
  goalsBehind,
  incomeDrop,
  largeExpenses,
  lastMonthChanges,
  lotsInOther,
  minChange,
  onCourseToOverspend,
  overBudget,
  overdueBills,
  runRules,
  savingsRate,
  subscriptions,
  type InsightData,
} from "./rules";

const FOOD = 1;
const RENT = 2;
const FUN = 3;
const OTHER = 4;
const cat = (id: number, name: string) => ({ id, name, color: "#000000", icon: "circle", archived: false });
const months = ["2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"];

/** Seven steady months: ₹1L income, ₹10k food, ₹30k rent, ₹5k fun. */
function data(o: Partial<InsightData> = {}): InsightData {
  const spend = new Map(
    months.map((m) => [
      m,
      new Map([
        [FOOD, 10_000_00],
        [RENT, 30_000_00],
        [FUN, 5_000_00],
      ]),
    ]),
  );
  return {
    today: "2026-10-15",
    base: "INR",
    currentYm: "2026-10",
    previous: months,
    spend,
    income: new Map(months.map((m) => [m, 1_00_000_00])),
    categories: new Map([
      [FOOD, { id: FOOD, name: "Groceries" }],
      [RENT, { id: RENT, name: "Rent" }],
      [FUN, { id: FUN, name: "Entertainment" }],
      [OTHER, { id: OTHER, name: "Other" }],
    ]),
    thisMonth: [],
    usualRestOfMonth: new Map(),
    history: new Map(),
    weekdays: [1, 1, 1, 1, 1, 1, 1],
    other: null,
    budget: buildBudgetReport({
      ym: "2026-10",
      today: "2026-10-15",
      base: "INR",
      rate: null,
      categories: [],
      budgets: [],
      spending: [],
    }),
    goals: [],
    overdueBills: [],
    subscriptionsMonthly: null,
    ...o,
  };
}

const withMonth = (d: InsightData, ym: string, values: [number, number][]) => {
  d.spend.set(ym, new Map(values));
  return d;
};

describe("minChange", () => {
  it("is 2% of a typical month, at least ₹500", () => {
    expect(minChange(data())).toBe(900_00); // 2% of ₹45,000
    expect(minChange(data({ spend: new Map() }))).toBe(500_00);
  });
});

describe("budget rules", () => {
  const report = (spent: number, budget: number, today = "2026-10-15") =>
    buildBudgetReport({
      ym: "2026-10",
      today,
      base: "INR",
      rate: null,
      categories: [cat(FOOD, "Groceries")],
      budgets: [{ categoryId: FOOD, amountMinor: budget, currency: "INR" }],
      spending: [{ categoryId: FOOD, amountMinor: spent, currency: "INR", fxRateMicro: 1 }],
    });

  it("flags categories over budget", () => {
    expect(overBudget(data({ budget: report(12_000_00, 10_000_00) }))).toMatchObject([
      {
        tone: "alert",
        title: "Groceries is ₹2,000 over budget",
        href: "/transactions?month=2026-10&category=1",
      },
    ]);
    expect(overBudget(data({ budget: report(9_000_00, 10_000_00) }))).toEqual([]);
  });

  it("warns when spending so far plus a usual rest of month overshoots", () => {
    const usualRestOfMonth = new Map([[FOOD, 5_000_00]]);
    // ₹7,000 so far + ₹5,000 usually still to come = ₹12,000 against ₹10,000.
    expect(
      onCourseToOverspend(data({ usualRestOfMonth, budget: report(7_000_00, 10_000_00) }))[0],
    ).toMatchObject({
      tone: "warn",
      title: "Groceries is on course to end ₹2,000 over budget",
    });
    expect(onCourseToOverspend(data({ usualRestOfMonth, budget: report(4_000_00, 10_000_00) }))).toEqual([]);
    // Not in the first week, and not without any history for the category.
    expect(
      onCourseToOverspend(
        data({ usualRestOfMonth, today: "2026-10-03", budget: report(5_000_00, 10_000_00, "2026-10-03") }),
      ),
    ).toEqual([]);
    expect(onCourseToOverspend(data({ budget: report(7_000_00, 10_000_00) }))).toEqual([]);
  });

  it("doesn't flag a one-off payment like rent that's already been made", () => {
    // Paid in full early in the month; nothing usually follows.
    const rentLike = data({ usualRestOfMonth: new Map([[FOOD, 0]]), budget: report(10_000_00, 10_000_00) });
    expect(onCourseToOverspend(rentLike)).toEqual([]);
  });
});

describe("spending changes", () => {
  it("notices an unbudgeted category already above a usual month", () => {
    const d = withMonth(data(), "2026-10", [[FUN, 7_000_00]]);
    expect(aboveUsualThisMonth(d)).toMatchObject([
      { tone: "warn", title: "Entertainment is already 40% above a usual month" },
    ]);
    expect(aboveUsualThisMonth(withMonth(data(), "2026-10", [[FUN, 5_500_00]]))).toEqual([]);
  });

  it("compares last month with the three before: rises and falls", () => {
    const d = withMonth(data(), "2026-09", [
      [FOOD, 15_000_00],
      [RENT, 30_000_00],
      [FUN, 2_000_00],
    ]);
    expect(lastMonthChanges(d).map((i) => [i.tone, i.title])).toEqual([
      ["info", "Groceries was 50% higher in September"],
      ["good", "Entertainment was 60% lower in September"],
    ]);
    expect(lastMonthChanges(data())).toEqual([]);
  });

  it("ignores one-off spending when looking for trends", () => {
    // A ₹20,000 course in July only: September having none isn't a "100% drop".
    const d = data();
    d.spend.get("2026-07")!.set(OTHER, 20_000_00);
    expect(lastMonthChanges(d)).toEqual([]);
    expect(aboveUsualThisMonth(withMonth(d, "2026-10", [[OTHER, 25_000_00]]))).toEqual([]);
  });

  it("spots a one-off expense far above the usual for its category", () => {
    const d = data({
      thisMonth: [
        {
          id: 9,
          date: "2026-10-12",
          categoryId: FOOD,
          amount: 6_000_00,
          note: "Party supplies",
          recurring: false,
        },
        { id: 10, date: "2026-10-13", categoryId: FOOD, amount: 1_200_00, note: null, recurring: false },
        // Recurring items are expected, however large.
        {
          id: 11,
          date: "2026-10-14",
          categoryId: FOOD,
          amount: 9_000_00,
          note: "Meal plan",
          recurring: true,
        },
      ],
      history: new Map([[FOOD, [1_000_00, 1_500_00, 1_200_00, 800_00, 1_300_00]]]),
    });
    expect(largeExpenses(d)).toMatchObject([
      {
        tone: "info",
        title: "A ₹6,000 Groceries expense on Mon 12 Oct",
        detail: expect.stringContaining("most are under ₹1,500"),
      },
    ]);
    expect(largeExpenses(data({ thisMonth: d.thisMonth, history: new Map([[FOOD, [1, 2]]]) }))).toEqual([]);
  });
});

describe("income and savings", () => {
  it("praises a better savings rate and warns about a worse one", () => {
    const better = withMonth(data(), "2026-09", [
      [FOOD, 5_000_00],
      [RENT, 30_000_00],
    ]);
    expect(savingsRate(better)).toMatchObject([
      { tone: "good", title: "You saved 65% of your income in September" },
    ]);
    const worse = withMonth(data(), "2026-09", [
      [FOOD, 30_000_00],
      [RENT, 30_000_00],
    ]);
    expect(savingsRate(worse)).toMatchObject([
      { tone: "warn", detail: "Down from 55% on average over the months before." },
    ]);
    expect(savingsRate(data())).toEqual([]);
  });

  it("raises an alert when spending beat income", () => {
    const d = withMonth(data(), "2026-09", [[RENT, 1_20_000_00]]);
    expect(savingsRate(d)).toMatchObject([
      { tone: "alert", title: "You spent more than you earned in September" },
    ]);
  });

  it("warns when income dropped by a quarter or more", () => {
    const d = data();
    d.income.set("2026-09", 60_000_00);
    expect(incomeDrop(d)).toMatchObject([{ tone: "warn", title: "Income was 40% lower in September" }]);
    expect(incomeDrop(data())).toEqual([]);
  });
});

describe("everything else", () => {
  it("overdue bills, goals behind, subscriptions", () => {
    expect(overdueBills(data({ overdueBills: [{ name: "Electricity", date: "2026-10-06" }] }))[0].title).toBe(
      "Electricity is overdue",
    );
    const goal = {
      id: 1,
      name: "Emergency fund",
      archived: false,
      currency: "INR",
      deadline: "2027-06-30",
      progress: { status: "behind", perMonthNeeded: 16_332_00, remaining: 1_32_000_00 },
    } as unknown as GoalView;
    expect(goalsBehind(data({ goals: [goal] }))[0]).toMatchObject({
      title: "Emergency fund is behind",
      detail: "Save ₹16,332 a month to reach it by June 2027.",
    });
    expect(subscriptions(data({ subscriptionsMonthly: 2_950_00 }))[0].title).toBe(
      "Subscriptions cost ₹2,950 a month",
    );
  });

  it("names the busiest weekday only when it really stands out", () => {
    expect(busiestDay(data({ weekdays: [10, 10, 10, 10, 10, 10, 40] }))[0].title).toBe(
      "Saturdays are your biggest spending day",
    );
    expect(busiestDay(data({ weekdays: [10, 11, 10, 12, 10, 10, 14] }))).toEqual([]);
  });

  it("suggests recategorising when a lot sits in Other", () => {
    expect(lotsInOther(data({ other: { categoryId: OTHER, share: 0.25, amount: 10_000_00 } }))[0].title).toBe(
      '25% of recent spending is in "Other"',
    );
    expect(lotsInOther(data({ other: { categoryId: OTHER, share: 0.05, amount: 10_000_00 } }))).toEqual([]);
  });

  it("orders alerts first, then warnings, good news and information", () => {
    const d = withMonth(
      data({ overdueBills: [{ name: "Electricity", date: "2026-10-06" }], subscriptionsMonthly: 2_950_00 }),
      "2026-09",
      [
        [FOOD, 5_000_00],
        [RENT, 30_000_00],
      ],
    );
    expect(runRules(d).map((i) => [i.tone, i.title])).toEqual([
      ["alert", "Electricity is overdue"],
      ["good", "Groceries was 50% lower in September"],
      ["good", "Entertainment was 100% lower in September"],
      ["good", "You saved 65% of your income in September"],
      ["info", "Subscriptions cost ₹2,950 a month"],
    ]);
  });

  it("produces a sensible set from a year of demo data", () => {
    const db = createTestDb();
    seedDemoData(db, generateDemoData({ today: "2026-10-27" }));
    const insights = loadInsights(db, { today: "2026-10-27", base: "INR" });
    expect(insights.length).toBeGreaterThan(3);
    expect(new Set(insights.map((i) => i.id)).size).toBe(insights.length);
    expect(insights.map((i) => i.id)).toEqual(expect.arrayContaining(["subscriptions", "goal:2"]));
  });
});
