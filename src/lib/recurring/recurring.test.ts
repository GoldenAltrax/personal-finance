import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { categories, paymentMethods, recurringRules, transactions } from "@/db/schema";
import { setMonthUnlocked } from "@/lib/months";
import {
  createRule,
  deleteRule,
  listRules,
  markOccurrencePaid,
  postDueRecurring,
  setRuleActive,
  skipOccurrence,
  updateRule,
  upcoming,
} from "./recurring";

let db: AppDatabase;
let rent: number;
let utilities: number;
let salary: number;
let bank: number;
const rateFor = vi.fn(async () => 95_000_000);

beforeEach(() => {
  db = createTestDb();
  rateFor.mockClear();
  rent = db.insert(categories).values({ name: "Rent", kind: "expense" }).returning().get().id;
  utilities = db.insert(categories).values({ name: "Utilities", kind: "expense" }).returning().get().id;
  salary = db.insert(categories).values({ name: "Salary", kind: "income" }).returning().get().id;
  bank = db.insert(paymentMethods).values({ name: "Bank transfer" }).returning().get().id;
});

const input = (o: Record<string, string> = {}) => ({
  name: "Rent",
  kind: "expense",
  amount: "32,000",
  currency: "INR",
  categoryId: String(rent),
  paymentMethodId: String(bank),
  note: "",
  frequency: "monthly",
  interval: "1",
  startDate: "2026-01-03",
  endDate: "",
  autoPost: "on",
  isSubscription: "",
  ...o,
});
const posted = () =>
  db
    .select({ date: transactions.date, amount: transactions.amountMinor, note: transactions.note })
    .from(transactions)
    .orderBy(transactions.date)
    .all();
const ruleRow = (id: number) => db.select().from(recurringRules).where(eq(recurringRules.id, id)).get()!;

describe("createRule", () => {
  it("starts at the first occurrence on or after today, without backfilling", () => {
    const r = createRule(db, input(), { today: "2026-10-27" });
    expect(r).toMatchObject({
      nextRunDate: "2026-11-03",
      dayOfMonth: 3,
      autoPost: true,
      amountMinor: 32_000_00,
    });
    expect(createRule(db, input({ startDate: "2026-12-15" }), { today: "2026-10-27" }).nextRunDate).toBe(
      "2026-12-15",
    );
    expect(createRule(db, input({ startDate: "2026-10-27" }), { today: "2026-10-27" }).nextRunDate).toBe(
      "2026-10-27",
    );
  });

  it("stores no day of month for weekly rules", () => {
    expect(createRule(db, input({ frequency: "weekly" }), { today: "2026-10-27" }).dayOfMonth).toBeNull();
  });

  it.each([
    [{ name: " " }, /name/],
    [{ amount: "0" }, /greater than zero/],
    [{ interval: "0" }, /at least/],
    [{ interval: "1.5" }, /whole number/],
    [{ frequency: "daily" }, /how often/],
    [{ startDate: "2026-02-30" }, /valid start date/],
    [{ endDate: "2025-01-01" }, /on or after the start/],
    [{ categoryId: String(999) }, /Choose a category/],
  ])("rejects %j", (o, message) => {
    expect(() => createRule(db, input(o), { today: "2026-10-27" })).toThrow(message);
  });

  it("checks the category matches the kind, and refuses schedules that already ended", () => {
    expect(() => createRule(db, input({ categoryId: String(salary) }), { today: "2026-10-27" })).toThrow(
      /income category/,
    );
    expect(() => createRule(db, input({ endDate: "2026-06-30" }), { today: "2026-10-27" })).toThrow(
      /already ended/,
    );
  });
});

describe("postDueRecurring", () => {
  it("posts every missed occurrence once, then moves the schedule on", async () => {
    const r = createRule(db, input({ startDate: "2026-08-03" }), { today: "2026-08-01" });
    expect(await postDueRecurring(db, { today: "2026-10-27", rateFor })).toBe(3);
    expect(posted()).toEqual([
      { date: "2026-08-03", amount: 32_000_00, note: "Rent" },
      { date: "2026-09-03", amount: 32_000_00, note: "Rent" },
      { date: "2026-10-03", amount: 32_000_00, note: "Rent" },
    ]);
    expect(ruleRow(r.id).nextRunDate).toBe("2026-11-03");
    // Running again (e.g. the hourly job) adds nothing.
    expect(await postDueRecurring(db, { today: "2026-10-27", rateFor })).toBe(0);
    expect(posted()).toHaveLength(3);
  });

  it("never double-posts even if the schedule pointer is stale", async () => {
    const r = createRule(db, input({ startDate: "2026-10-03" }), { today: "2026-10-01" });
    await postDueRecurring(db, { today: "2026-10-03", rateFor });
    db.update(recurringRules).set({ nextRunDate: "2026-10-03" }).where(eq(recurringRules.id, r.id)).run();
    expect(await postDueRecurring(db, { today: "2026-10-03", rateFor })).toBe(0);
    expect(posted()).toHaveLength(1);
  });

  it("looks up the rate for each date and posts into locked months", async () => {
    createRule(db, input({ startDate: "2026-09-30", currency: "USD", amount: "20" }), {
      today: "2026-09-01",
    });
    await postDueRecurring(db, { today: "2026-10-05", rateFor });
    expect(rateFor).toHaveBeenCalledWith("2026-09-30");
    expect(posted()).toEqual([{ date: "2026-09-30", amount: 20_00, note: "Rent" }]);
  });

  it("ends a rule after its last occurrence", async () => {
    const r = createRule(db, input({ startDate: "2026-09-03", endDate: "2026-10-03" }), {
      today: "2026-09-01",
    });
    await postDueRecurring(db, { today: "2026-12-01", rateFor });
    expect(posted()).toHaveLength(2);
    expect(ruleRow(r.id).active).toBe(false);
  });

  it("ignores reminders and paused rules", async () => {
    createRule(db, input({ autoPost: "" }), { today: "2026-10-01" });
    const paused = createRule(db, input(), { today: "2026-10-01" });
    setRuleActive(db, paused.id, false, { today: "2026-10-01" });
    expect(await postDueRecurring(db, { today: "2026-12-31", rateFor })).toBe(0);
  });
});

describe("reminders", () => {
  const bill = () =>
    createRule(
      db,
      input({
        name: "Electricity",
        categoryId: String(utilities),
        amount: "2500",
        autoPost: "",
        startDate: "2026-09-06",
      }),
      {
        today: "2026-09-01",
      },
    );

  it("marks the next occurrence paid with the real amount and moves on", async () => {
    const r = bill();
    setMonthUnlocked(db, "2026-09", true);
    await markOccurrencePaid(
      db,
      r.id,
      { date: "2026-09-06", amount: "2,340.50" },
      { today: "2026-10-27", rateFor },
    );
    expect(posted()).toEqual([{ date: "2026-09-06", amount: 2_340_50, note: "Electricity" }]);
    expect(ruleRow(r.id).nextRunDate).toBe("2026-10-06");
  });

  it("respects the month lock and validates the amount and date", async () => {
    const r = bill();
    const deps = { today: "2026-10-27", rateFor, now: new Date("2026-10-27T12:00:00") };
    await expect(markOccurrencePaid(db, r.id, { date: "2026-09-06", amount: "100" }, deps)).rejects.toThrow(
      /locked/,
    );
    await expect(markOccurrencePaid(db, r.id, { date: "2026-09-06", amount: "abc" }, deps)).rejects.toThrow(
      /amount/,
    );
    await expect(markOccurrencePaid(db, r.id, { date: "2026-10-06", amount: "100" }, deps)).rejects.toThrow(
      /isn't due/,
    );
    expect(posted()).toHaveLength(0);
  });

  it("skips an occurrence without recording anything", () => {
    const r = bill();
    skipOccurrence(db, r.id, "2026-09-06");
    expect(ruleRow(r.id).nextRunDate).toBe("2026-10-06");
    expect(posted()).toHaveLength(0);
    expect(() => skipOccurrence(db, r.id, "2026-09-06")).toThrow(/isn't due/);
  });

  it("can't mark auto-add rules paid", async () => {
    const r = createRule(db, input(), { today: "2026-10-27" });
    await expect(
      markOccurrencePaid(db, r.id, { date: r.nextRunDate, amount: "1" }, { today: "2026-10-27", rateFor }),
    ).rejects.toThrow(/isn't due/);
  });
});

describe("editing", () => {
  it("resuming skips what fell due while paused", async () => {
    const r = createRule(db, input({ startDate: "2026-07-03" }), { today: "2026-07-01" });
    await postDueRecurring(db, { today: "2026-07-10", rateFor });
    setRuleActive(db, r.id, false, { today: "2026-07-10" });
    setRuleActive(db, r.id, true, { today: "2026-10-27" });
    expect(ruleRow(r.id)).toMatchObject({ active: true, nextRunDate: "2026-11-03" });
  });

  it("recomputes the next date on edit without repeating posted occurrences", async () => {
    const r = createRule(db, input({ startDate: "2026-10-03" }), { today: "2026-10-01" });
    await postDueRecurring(db, { today: "2026-10-05", rateFor });
    // Move it to the 1st: October 1st is before the last posting, so the next is November 1st.
    const updated = updateRule(db, r.id, input({ startDate: "2026-09-01" }), { today: "2026-10-05" });
    expect(updated.nextRunDate).toBe("2026-11-01");
    // Move it later in the month: October 20th is still to come.
    expect(
      updateRule(db, r.id, input({ startDate: "2026-09-20" }), { today: "2026-10-05" }).nextRunDate,
    ).toBe("2026-10-20");
  });

  it("deleting a rule keeps the transactions it added, still marked as recurring", async () => {
    const r = createRule(db, input({ startDate: "2026-10-03" }), { today: "2026-10-01" });
    await postDueRecurring(db, { today: "2026-10-05", rateFor });
    deleteRule(db, r.id);
    expect(posted()).toHaveLength(1);
    expect(listRules(db)).toEqual([]);
    expect(db.select().from(transactions).get()).toMatchObject({
      recurringRuleId: null,
      fromRecurring: true,
    });
  });

  it("editing an overdue reminder keeps the unpaid occurrence", () => {
    const bill = createRule(
      db,
      input({ name: "Electricity", categoryId: String(utilities), autoPost: "", startDate: "2026-09-06" }),
      { today: "2026-09-01" },
    );
    const edit = (o: Record<string, string>) =>
      updateRule(
        db,
        bill.id,
        input({ name: "Electricity", categoryId: String(utilities), startDate: "2026-09-06", ...o }),
        { today: "2026-10-27" },
      );
    // Still a reminder, new amount: September's bill is still owed.
    expect(edit({ amount: "2,800", autoPost: "" }).nextRunDate).toBe("2026-09-06");
    // A new day of the month moves the owed bill to that day.
    expect(edit({ startDate: "2026-09-10", autoPost: "" }).nextRunDate).toBe("2026-09-10");
    // Switching to auto-add never posts the backlog.
    expect(edit({ autoPost: "on" }).nextRunDate).toBe("2026-11-06");
  });
});

describe("upcoming", () => {
  it("lists what's due soon, with overdue reminders first and only the next one actionable", () => {
    createRule(db, input({ startDate: "2026-11-03" }), { today: "2026-10-27" });
    createRule(
      db,
      input({
        name: "Electricity",
        categoryId: String(utilities),
        autoPost: "",
        startDate: "2026-10-06",
        frequency: "weekly",
        interval: "2",
      }),
      { today: "2026-10-01" },
    );
    const items = upcoming(listRules(db), { today: "2026-10-27", days: 14 });
    expect(items.map((u) => [u.date, u.rule.name, u.overdue, u.actionable])).toEqual([
      ["2026-10-06", "Electricity", true, true],
      ["2026-10-20", "Electricity", true, false],
      ["2026-11-03", "Electricity", false, false],
      ["2026-11-03", "Rent", false, false],
    ]);
  });

  it("only lets a reminder be marked paid within a week of its due date", () => {
    createRule(
      db,
      input({ name: "Electricity", categoryId: String(utilities), autoPost: "", startDate: "2026-11-06" }),
      {
        today: "2026-10-27",
      },
    );
    const at = (today: string) => upcoming(listRules(db), { today, days: 30 })[0].actionable;
    expect(at("2026-10-27")).toBe(false);
    expect(at("2026-10-30")).toBe(true);
  });
});
