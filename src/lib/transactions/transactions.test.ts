import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { categories, paymentMethods, tags, transactionTags, transactions } from "@/db/schema";
import { setMonthUnlocked } from "@/lib/months";
import { createTransaction, deleteTransaction, tagsFor, updateTransaction } from "./transactions";

let db: AppDatabase;
let groceries: number;
let salary: number;
let upi: number;
const now = new Date("2026-10-15T12:00:00");
const rateFor = vi.fn(async () => 95_000_000);
const deps = { rateFor, now };

beforeEach(() => {
  db = createTestDb();
  rateFor.mockClear();
  groceries = db.insert(categories).values({ name: "Groceries", kind: "expense" }).returning().get().id;
  salary = db.insert(categories).values({ name: "Salary", kind: "income" }).returning().get().id;
  upi = db.insert(paymentMethods).values({ name: "UPI" }).returning().get().id;
});

const input = (overrides: Record<string, string> = {}) => ({
  kind: "expense",
  amount: "1,299.50",
  currency: "INR",
  date: "2026-10-14",
  categoryId: String(groceries),
  paymentMethodId: String(upi),
  note: "  weekly   shop ",
  tags: "food, Home,food",
  fxRate: "",
  ...overrides,
});

describe("createTransaction", () => {
  it("stores minor units, the looked-up rate, a tidy note and de-duplicated tags", async () => {
    const t = await createTransaction(db, input(), deps);
    expect(t).toMatchObject({
      kind: "expense",
      amountMinor: 129950,
      currency: "INR",
      fxRateMicro: 95_000_000,
      paymentMethodId: upi,
      note: "weekly shop",
    });
    expect(rateFor).toHaveBeenCalledWith("2026-10-14");
    expect(
      tagsFor(db, [t.id])
        .get(t.id)
        ?.map((x) => x.name),
    ).toEqual(["food", "Home"]);
  });

  it("reuses existing tags ignoring case", async () => {
    db.insert(tags).values({ name: "Food" }).run();
    const t = await createTransaction(db, input({ tags: "FOOD" }), deps);
    expect(db.select().from(tags).all()).toHaveLength(1);
    expect(
      tagsFor(db, [t.id])
        .get(t.id)
        ?.map((x) => x.name),
    ).toEqual(["Food"]);
  });

  it("uses a typed-in rate instead of looking one up", async () => {
    const t = await createTransaction(db, input({ currency: "USD", fxRate: "96.25" }), deps);
    expect(t.fxRateMicro).toBe(96_250_000);
    expect(rateFor).not.toHaveBeenCalled();
  });

  it("allows an empty payment method, note and tags", async () => {
    const t = await createTransaction(db, input({ paymentMethodId: "", note: "", tags: "" }), deps);
    expect(t).toMatchObject({ paymentMethodId: null, note: null });
  });

  it.each([
    [{ amount: "0" }, /greater than zero/],
    [{ amount: "12.345" }, /greater than zero/],
    [{ amount: "-5" }, /greater than zero/],
    [{ kind: "transfer" }, /income or expense/],
    [{ currency: "EUR" }, /currency/],
    [{ date: "2026-02-30" }, /valid date/],
    [{ categoryId: "" }, /Choose a category/],
    [{ categoryId: "999" }, /Choose a category/],
    [{ note: "x".repeat(201) }, /at most 200/],
    [{ tags: "a,b,c,d,e,f,g,h,i,j,k" }, /at most 10 tags/],
    [{ tags: "x".repeat(31) }, /at most 30/],
    [{ fxRate: "0" }, /exchange rate/],
  ])("rejects %j", async (overrides, message) => {
    await expect(createTransaction(db, input(overrides), deps)).rejects.toThrow(message);
    expect(db.select().from(transactions).all()).toHaveLength(0);
  });

  it("requires a category of the same kind", async () => {
    await expect(createTransaction(db, input({ categoryId: String(salary) }), deps)).rejects.toThrow(
      /"Salary" is an income category/,
    );
  });

  it("refuses archived categories and payment methods for new entries", async () => {
    db.update(categories).set({ archived: true }).run();
    await expect(createTransaction(db, input(), deps)).rejects.toThrow(/archived/);
    db.update(categories).set({ archived: false }).run();
    db.update(paymentMethods).set({ archived: true }).run();
    await expect(createTransaction(db, input(), deps)).rejects.toThrow(/"UPI" is archived/);
  });

  it("refuses locked past months, and accepts them once unlocked", async () => {
    await expect(createTransaction(db, input({ date: "2026-09-30" }), deps)).rejects.toThrow(
      "September 2026 is locked",
    );
    expect(rateFor).not.toHaveBeenCalled();
    setMonthUnlocked(db, "2026-09", true);
    await expect(createTransaction(db, input({ date: "2026-09-30" }), deps)).resolves.toBeDefined();
  });

  it("doesn't save anything when a tag can't be written", async () => {
    // Simulate a failure midway: the transaction row must roll back with it.
    db.$client.exec(
      "create trigger no_tags before insert on transaction_tags begin select raise(abort, 'boom'); end;",
    );
    await expect(createTransaction(db, input(), deps)).rejects.toThrow(/boom/);
    expect(db.select().from(transactions).all()).toHaveLength(0);
  });
});

describe("updateTransaction", () => {
  it("keeps the original rate unless the date changes", async () => {
    const t = await createTransaction(db, input(), deps);
    rateFor.mockResolvedValue(97_000_000);
    const same = await updateTransaction(db, t.id, input({ amount: "10" }), deps);
    expect(same).toMatchObject({ amountMinor: 1000, fxRateMicro: 95_000_000 });
    const moved = await updateTransaction(db, t.id, input({ date: "2026-10-01" }), deps);
    expect(moved.fxRateMicro).toBe(97_000_000);
    rateFor.mockResolvedValue(95_000_000);
  });

  it("replaces tags", async () => {
    const t = await createTransaction(db, input(), deps);
    await updateTransaction(db, t.id, input({ tags: "travel" }), deps);
    expect(
      tagsFor(db, [t.id])
        .get(t.id)
        ?.map((x) => x.name),
    ).toEqual(["travel"]);
    // Old tags stay around for reuse.
    expect(db.select().from(tags).all()).toHaveLength(3);
  });

  it("can switch kind along with a matching category", async () => {
    const t = await createTransaction(db, input(), deps);
    const updated = await updateTransaction(
      db,
      t.id,
      input({ kind: "income", categoryId: String(salary) }),
      deps,
    );
    expect(updated).toMatchObject({ kind: "income", categoryId: salary });
  });

  it("keeps an archived category that's already set", async () => {
    const t = await createTransaction(db, input(), deps);
    db.update(categories).set({ archived: true }).run();
    await expect(updateTransaction(db, t.id, input({ note: "edited" }), deps)).resolves.toMatchObject({
      note: "edited",
    });
  });

  it("can't move into or out of a locked month", async () => {
    const t = await createTransaction(db, input(), deps);
    await expect(updateTransaction(db, t.id, input({ date: "2026-08-01" }), deps)).rejects.toThrow(
      "August 2026 is locked",
    );
    setMonthUnlocked(db, "2026-08", true);
    await updateTransaction(db, t.id, input({ date: "2026-08-01" }), deps);
    setMonthUnlocked(db, "2026-08", false);
    await expect(updateTransaction(db, t.id, input({ date: "2026-10-01" }), deps)).rejects.toThrow(
      "August 2026 is locked",
    );
  });

  it("errors for a missing id", async () => {
    await expect(updateTransaction(db, 123, input(), deps)).rejects.toThrow(/no longer exists/);
  });
});

describe("deleteTransaction", () => {
  it("deletes the transaction and its tag links", async () => {
    const t = await createTransaction(db, input(), deps);
    deleteTransaction(db, t.id, now);
    expect(db.select().from(transactions).all()).toHaveLength(0);
    expect(db.select().from(transactionTags).all()).toHaveLength(0);
  });

  it("respects the month lock", async () => {
    setMonthUnlocked(db, "2026-09", true);
    const t = await createTransaction(db, input({ date: "2026-09-10" }), deps);
    setMonthUnlocked(db, "2026-09", false);
    expect(() => deleteTransaction(db, t.id, now)).toThrow(/locked/);
  });
});
