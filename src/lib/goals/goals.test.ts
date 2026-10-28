import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { goalContributions } from "@/db/schema";
import {
  addContribution,
  createGoal,
  deleteContribution,
  deleteGoal,
  goalProgress,
  listContributions,
  listGoals,
  savedFor,
  setGoalArchived,
  updateGoal,
} from "./goals";

let db: AppDatabase;
beforeEach(() => {
  db = createTestDb();
});

const goalInput = (o: Record<string, string> = {}) => ({
  name: "Emergency fund",
  target: "3,00,000",
  currency: "INR",
  deadline: "2027-06-30",
  color: "#22C55E",
  icon: "shield-check",
  ...o,
});
const add = (goalId: number, amount: string, date = "2026-10-01", direction = "add") =>
  addContribution(db, goalId, { amount, date, direction, note: "" });

describe("goals", () => {
  it("creates and validates goals", () => {
    const g = createGoal(db, goalInput());
    expect(g).toMatchObject({
      targetMinor: 3_00_000_00,
      currency: "INR",
      color: "#22c55e",
      deadline: "2027-06-30",
    });
    expect(createGoal(db, goalInput({ deadline: "" })).deadline).toBeNull();
    for (const [o, msg] of [
      [{ name: "" }, /name/],
      [{ target: "0" }, /greater than zero/],
      [{ currency: "EUR" }, /currency/],
      [{ deadline: "2027-02-30" }, /valid date/],
      [{ color: "green" }, /colour/],
      [{ icon: "rocket-ship" }, /icon/],
    ] as const) {
      expect(() => createGoal(db, goalInput(o))).toThrow(msg);
    }
  });

  it("can change currency only while it has no money in it", () => {
    const g = createGoal(db, goalInput());
    expect(updateGoal(db, g.id, goalInput({ currency: "USD", target: "4000" })).currency).toBe("USD");
    add(g.id, "100");
    expect(() => updateGoal(db, g.id, goalInput({ currency: "INR" }))).toThrow(/recorded in USD/);
  });

  it("tracks deposits and withdrawals, never below zero", () => {
    const g = createGoal(db, goalInput());
    add(g.id, "50,000");
    add(g.id, "20,000", "2026-10-05");
    add(g.id, "15,000", "2026-10-06", "withdraw");
    expect(savedFor(db, g.id)).toBe(55_000_00);
    expect(() => add(g.id, "55,000.01", "2026-10-07", "withdraw")).toThrow("Only ₹55,000.00 is saved");
    expect(listContributions(db, g.id).map((c) => c.amountMinor)).toEqual([-15_000_00, 20_000_00, 50_000_00]);
  });

  it("refuses to delete an entry if that would leave the goal negative", () => {
    const g = createGoal(db, goalInput());
    const deposit = add(g.id, "100");
    const withdrawal = add(g.id, "80", "2026-10-02", "withdraw");
    expect(() => deleteContribution(db, deposit.id)).toThrow(/below zero/);
    deleteContribution(db, withdrawal.id);
    deleteContribution(db, deposit.id);
    expect(savedFor(db, g.id)).toBe(0);
  });

  it("refuses money movements on archived goals, and deleting removes history", () => {
    const g = createGoal(db, goalInput());
    add(g.id, "100");
    setGoalArchived(db, g.id, true);
    expect(() => add(g.id, "1")).toThrow(/archived/);
    deleteGoal(db, g.id);
    expect(db.select().from(goalContributions).all()).toEqual([]);
  });

  it("lists goals with progress, deadlines first and archived last", () => {
    createGoal(db, goalInput({ name: "Car", deadline: "2028-01-01" }));
    createGoal(db, goalInput({ name: "Someday", deadline: "" }));
    const soon = createGoal(db, goalInput({ name: "Trip", target: "60,000", deadline: "2026-12-31" }));
    const old = createGoal(db, goalInput({ name: "Old" }));
    setGoalArchived(db, old.id, true);
    add(soon.id, "30,000", "2026-10-01");
    const list = listGoals(db, "2026-10-27");
    expect(list.map((g) => g.name)).toEqual(["Trip", "Car", "Someday", "Old"]);
    expect(list[0]).toMatchObject({ contributions: 1, progress: { saved: 30_000_00, ratio: 0.5 } });
  });
});

describe("goalProgress", () => {
  const goal = { targetMinor: 12_000_00, deadline: "2027-01-01" };
  const base = { startDate: "2026-01-01", today: "2026-07-02", recentNet: 0 }; // halfway: day 182 of 365

  it("is on track when at least the even-saving amount is put aside", () => {
    expect(goalProgress(goal, { ...base, saved: 6_000_00 }).status).toBe("on-track");
    expect(goalProgress(goal, { ...base, saved: 5_900_00 }).status).toBe("behind");
  });

  it("works out the monthly amount still needed", () => {
    // ₹6,000 left over 183 days ≈ 6.01 months.
    expect(goalProgress(goal, { ...base, saved: 6_000_00 }).perMonthNeeded).toBe(
      Math.round((6_000_00 * 30.4375) / 183),
    );
    // Less than a month left: everything that remains.
    expect(goalProgress(goal, { ...base, today: "2026-12-20", saved: 11_000_00 }).perMonthNeeded).toBe(
      1_000_00,
    );
  });

  it("projects a finish date from the recent saving rate", () => {
    // ₹9,000 in the last 90 days = ₹100/day; ₹3,000 left → 30 days.
    const p = goalProgress(goal, { ...base, saved: 9_000_00, recentNet: 9_000_00 });
    expect(p.projectedDate).toBe("2026-08-01");
    expect(goalProgress(goal, { ...base, saved: 9_000_00, recentNet: -100 }).projectedDate).toBeNull();
  });

  it("handles complete, overdue and open-ended goals", () => {
    expect(goalProgress(goal, { ...base, saved: 15_000_00 })).toMatchObject({
      status: "complete",
      ratio: 1,
      remaining: 0,
      perMonthNeeded: null,
      projectedDate: null,
    });
    expect(goalProgress(goal, { ...base, today: "2027-02-01", saved: 1 })).toMatchObject({
      status: "overdue",
      perMonthNeeded: null,
    });
    expect(goalProgress({ ...goal, deadline: null }, { ...base, saved: 1 })).toMatchObject({
      status: "open",
      perMonthNeeded: null,
    });
  });
});
