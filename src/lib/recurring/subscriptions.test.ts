import { describe, expect, it } from "vitest";
import type { RuleView } from "./recurring";
import { summarizeSubscriptions, yearlyCost } from "./subscriptions";

const RATE = 100_000_000; // ₹100 per $1
const today = "2026-10-27";

let nextId = 1;
const rule = (o: Partial<RuleView>): RuleView =>
  ({
    id: nextId++,
    name: "Sub",
    kind: "expense",
    amountMinor: 100_00,
    currency: "INR",
    frequency: "monthly",
    interval: 1,
    active: true,
    isSubscription: true,
    autoPost: true,
    nextRunDate: "2026-11-20",
    category: { name: "Subscriptions", color: "#8b5cf6", icon: "repeat" },
    ...o,
  }) as RuleView;

describe("yearlyCost", () => {
  it("normalises every billing cycle to a year", () => {
    expect(yearlyCost({ amountMinor: 649_00, frequency: "monthly", interval: 1 })).toBe(7_788_00);
    expect(yearlyCost({ amountMinor: 1_499_00, frequency: "yearly", interval: 1 })).toBe(1_499_00);
    expect(yearlyCost({ amountMinor: 900_00, frequency: "monthly", interval: 3 })).toBe(3_600_00);
    expect(yearlyCost({ amountMinor: 100, frequency: "weekly", interval: 1 })).toBe(5_200);
    expect(yearlyCost({ amountMinor: 999, frequency: "yearly", interval: 2 })).toBe(500); // rounded
  });
});

describe("summarizeSubscriptions", () => {
  const rules = [
    rule({ name: "Netflix", amountMinor: 649_00 }),
    rule({ name: "ChatGPT", amountMinor: 20_00, currency: "USD", nextRunDate: "2026-10-30" }),
    rule({ name: "Prime", amountMinor: 1_499_00, frequency: "yearly" }),
    rule({ name: "Old gym", amountMinor: 2_000_00, active: false }),
    rule({ name: "Rent", amountMinor: 32_000_00, isSubscription: false }),
    rule({ name: "Cashback", kind: "income", amountMinor: 10_00 }),
  ];

  it("totals active subscriptions monthly and yearly in both currencies", () => {
    const s = summarizeSubscriptions(rules, { today, rate: RATE, sortBy: "INR" });
    // ₹7,788 + $240 (₹24,000) + ₹1,499
    expect(s.totals.yearly).toEqual({ INR: 33_287_00, USD: 332_87 });
    expect(s.totals.monthly.INR).toBe(649_00 + 2_000_00 + 124_92);
    expect(s.totals.count).toBe(3);
  });

  it("sorts by yearly cost, shares add to one, and flags renewals within a week", () => {
    const s = summarizeSubscriptions(rules, { today, rate: RATE, sortBy: "INR" });
    expect(s.active.map((i) => i.rule.name)).toEqual(["ChatGPT", "Netflix", "Prime"]);
    expect(s.active.reduce((a, i) => a + i.share, 0)).toBeCloseTo(1);
    expect(s.active.map((i) => i.renewsSoon)).toEqual([true, false, false]);
    expect(s.renewingSoon).toBe(1);
    expect(s.active[1].monthly).toEqual({ INR: 649_00, USD: 6_49 });
  });

  it("lists paused subscriptions separately and leaves out non-subscriptions and income", () => {
    const s = summarizeSubscriptions(rules, { today, rate: RATE, sortBy: "INR" });
    expect(s.paused.map((i) => i.rule.name)).toEqual(["Old gym"]);
  });

  it("can't total across currencies without a rate, but still works within one", () => {
    const s = summarizeSubscriptions(rules, { today, rate: null, sortBy: "INR" });
    expect(s.totals.yearly).toEqual({ INR: null, USD: null });
    const inrOnly = summarizeSubscriptions(
      rules.filter((r) => r.currency === "INR"),
      { today, rate: null, sortBy: "INR" },
    );
    expect(inrOnly.totals.yearly).toEqual({ INR: 9_287_00, USD: null });
    expect(inrOnly.active.map((i) => i.rule.name)).toEqual(["Netflix", "Prime"]);
  });

  it("is empty without subscriptions", () => {
    const s = summarizeSubscriptions([], { today, rate: RATE, sortBy: "INR" });
    expect(s).toEqual({
      active: [],
      paused: [],
      totals: { monthly: { INR: 0, USD: 0 }, yearly: { INR: 0, USD: 0 }, count: 0 },
      renewingSoon: 0,
    });
  });
});
