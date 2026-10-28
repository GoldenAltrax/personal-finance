import { describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import {
  budgets,
  categories,
  fxRates,
  recurringRules,
  tags,
  transactionTags,
  transactions,
} from "@/db/schema";
import { isIsoDate, ymOf } from "@/lib/dates";
import { loadDashboard } from "@/lib/dashboard/dashboard";
import { listGoals } from "@/lib/goals/goals";
import { loadNetWorth } from "@/lib/networth/networth";
import { DemoSeedError, generateDemoData, rng, seedDemoData } from "./demo-data";

const today = "2026-10-27";

describe("rng", () => {
  it("is deterministic per seed", () => {
    const a = rng(1);
    const b = rng(1);
    const c = rng(2);
    const seqA = [a.next(), a.next(), a.next()];
    expect([b.next(), b.next(), b.next()]).toEqual(seqA);
    expect(c.next()).not.toBe(seqA[0]);
    for (let i = 0; i < 1000; i++) {
      const n = a.int(3, 7);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
    }
  });
});

describe("generateDemoData", () => {
  const data = generateDemoData({ today });

  it("is the same every time for the same seed and date", () => {
    expect(generateDemoData({ today })).toEqual(data);
    expect(generateDemoData({ today, seed: 1 }).transactions).not.toEqual(data.transactions);
  });

  it("covers twelve months ending this month, never after today", () => {
    expect(data.months).toHaveLength(12);
    expect(data.months[0]).toBe("2025-11");
    expect(data.months.at(-1)).toBe("2026-10");
    const months = new Set(data.transactions.map((t) => ymOf(t.date)));
    expect([...months].sort()).toEqual(data.months);
    for (const t of data.transactions) {
      expect(isIsoDate(t.date)).toBe(true);
      expect(t.date <= today).toBe(true);
      expect(Number.isSafeInteger(t.amount) && t.amount > 0).toBe(true);
    }
  });

  it("includes both currencies, income and spending, and a tagged trip", () => {
    const usd = data.transactions.filter((t) => t.currency === "USD");
    expect(usd.some((t) => t.kind === "income")).toBe(true);
    expect(usd.some((t) => t.kind === "expense")).toBe(true);
    expect(data.transactions.filter((t) => t.tags.includes("goa trip")).length).toBeGreaterThan(1);
  });

  it("has a business-day rate series in a sensible range", () => {
    for (const r of data.rates) {
      const day = new Date(`${r.date}T00:00:00Z`).getUTCDay();
      expect(day).not.toBe(0);
      expect(day).not.toBe(6);
      expect(r.usdInrMicro).toBeGreaterThanOrEqual(91_000_000);
      expect(r.usdInrMicro).toBeLessThanOrEqual(97_000_000);
    }
  });
});

describe("seedDemoData", () => {
  it("fills an empty database so every page has something to show", () => {
    const db = createTestDb();
    const data = generateDemoData({ today });
    const counts = seedDemoData(db, data);

    expect(db.select().from(transactions).all()).toHaveLength(counts.transactions);
    expect(db.select().from(budgets).all()).toHaveLength(counts.budgets);
    expect(db.select().from(fxRates).all()).toHaveLength(counts.rates);
    expect(db.select().from(categories).all()).toHaveLength(22);
    expect(
      db
        .select()
        .from(tags)
        .all()
        .map((t) => t.name)
        .sort(),
    ).toEqual(["diwali", "family", "goa trip", "work"]);
    expect(db.select().from(transactionTags).all().length).toBeGreaterThan(0);
    // Recurring rules pick up after today, so seeding doesn't duplicate this month's sample items.
    const rules = db.select().from(recurringRules).all();
    expect(rules).toHaveLength(counts.recurring);
    expect(rules.every((r) => r.nextRunDate > today && r.active)).toBe(true);
    expect(rules.filter((r) => r.isSubscription).map((r) => r.name)).toEqual([
      "Netflix",
      "Spotify",
      "ChatGPT Plus",
      "iCloud+",
    ]);
    expect(rules.find((r) => r.name === "Health insurance")?.nextRunDate).toBe("2027-03-10");

    const nw = loadNetWorth(db, "2026-10");
    expect(nw.series).toHaveLength(12);
    expect(nw.balances.map((b) => [b.account.name, b.asOf])).toContainEqual(["US brokerage", "2026-07"]);
    expect(nw.series.every((m) => (m.net.INR ?? 0) > 0)).toBe(true);

    const goals = listGoals(db, today);
    expect(goals.map((g) => [g.name, g.progress.saved])).toEqual([
      ["New laptop", 750_00],
      ["Emergency fund", 12 * 15_000_00 - 12_000_00],
      ["Europe trip", 30_000_00],
    ]);

    // Every transaction carries a plausible rate, weekends included.
    for (const t of db.select().from(transactions).all()) {
      expect(t.fxRateMicro).toBeGreaterThanOrEqual(91_000_000);
    }

    const d = loadDashboard(db, "2026-10", { cur: "INR", base: "INR", today });
    expect(d.trend.every((m) => m.income.INR > 0 && m.expense.INR > 0)).toBe(true);
    expect(d.budget.lines.length).toBeGreaterThan(5);
    expect(d.slices.length).toBeGreaterThan(3);
  });

  it("refuses a database that already has data", () => {
    const db = createTestDb();
    db.insert(categories).values({ name: "Mine", kind: "expense" }).run();
    expect(() => seedDemoData(db, generateDemoData({ today }))).toThrow(DemoSeedError);
    expect(db.select().from(transactions).all()).toHaveLength(0);
  });
});
