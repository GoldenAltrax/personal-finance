import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { categories, fxRates, imports, paymentMethods, transactions } from "@/db/schema";
import { tagsFor } from "@/lib/transactions/transactions";
import { commitImport, listImports, listMappings, planImport, undoImport } from "./import";
import type { Mapping } from "./mapping";

let db: AppDatabase;
let other: number;
let salary: number;
let food: number;

// Shaped like an HDFC savings statement export (Indian-format amounts are quoted).
const quoted = [
  "Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.,Closing Balance",
  '01/10/26,SALARY OCT,,,"1,50,000.00","2,10,000.00"',
  '02/10/26,UPI-SWIGGY,,450.00,,"2,09,550.00"',
  '02/10/26,UPI-SWIGGY,,450.00,,"2,09,100.00"',
  '05/10/26,NETFLIX,,649.00,,"2,08,451.00"',
  "31/02/26,BAD DATE,,10.00,,0",
  "15/09/26,OLD RENT,,32000.00,,0",
].join("\n");

const mapping = (o: Partial<Mapping> = {}): Mapping => ({
  delimiter: ",",
  hasHeader: true,
  date: 0,
  dateOrder: "DMY",
  amountMode: "split",
  amount: null,
  debit: 3,
  credit: 4,
  negativeMeans: "expense",
  description: 1,
  category: null,
  method: null,
  tags: null,
  currencyColumn: null,
  currency: "INR",
  defaultExpenseCategoryId: other,
  defaultIncomeCategoryId: salary,
  defaultMethodId: null,
  ...o,
});

const now = new Date("2026-10-27T12:00:00");

beforeEach(() => {
  db = createTestDb();
  other = db.insert(categories).values({ name: "Other", kind: "expense" }).returning().get().id;
  food = db.insert(categories).values({ name: "Dining out", kind: "expense" }).returning().get().id;
  salary = db.insert(categories).values({ name: "Salary", kind: "income" }).returning().get().id;
  db.insert(fxRates)
    .values({ date: "2026-01-01", usdInrMicro: 95_000_000, source: "manual", fetchedAt: now })
    .run();
});

describe("planImport", () => {
  it("reads every row and explains the ones it can't use", () => {
    const plan = planImport(db, quoted, mapping(), now);
    expect(plan.rows.map((r) => [r.line, r.status, r.values?.kind, r.values?.amount, r.reason])).toEqual([
      [2, "ready", "income", 1_50_000_00, undefined],
      [3, "ready", "expense", 450_00, undefined],
      [4, "ready", "expense", 450_00, undefined], // a second identical coffee is kept
      [5, "ready", "expense", 649_00, undefined],
      [6, "error", undefined, undefined, 'Can\'t read the date "31/02/26".'],
      [7, "ready", "expense", 32_000_00, undefined],
    ]);
    expect(plan.counts).toMatchObject({ total: 6, ready: 5, error: 1, locked: 1, guessedCategory: 5 });
    expect(plan.rows[6 - 1].locked).toBe(true); // September is a locked past month
    expect(new Set(plan.rows.slice(1, 3).map((r) => r.hash)).size).toBe(2);
  });

  it("matches categories and payment methods by name, ignoring case", () => {
    db.insert(paymentMethods).values({ name: "UPI" }).run();
    const csv =
      "date,what,amount,cat,via\n2026-10-02,Swiggy,-450,dining OUT,upi\n2026-10-03,Thing,-10,Nope,Cash";
    const plan = planImport(
      db,
      csv,
      mapping({
        dateOrder: "YMD",
        amountMode: "signed",
        amount: 2,
        debit: null,
        credit: null,
        category: 3,
        method: 4,
      }),
      now,
    );
    expect(
      plan.rows.map((r) => [r.values?.categoryId, r.values?.categoryGuessed, r.values?.methodId]),
    ).toEqual([
      [food, false, 1],
      [other, true, null],
    ]);
  });

  it("validates the input", () => {
    expect(() => planImport(db, "", mapping(), now)).toThrow(/Choose a CSV/);
    expect(() => planImport(db, "a\n", { ...mapping(), date: -1 }, now)).toThrow();
    expect(() => planImport(db, "a,b\n", mapping(), now)).toThrow(/no rows/);
    expect(() => planImport(db, quoted, mapping({ defaultExpenseCategoryId: salary }), now)).toThrow(
      /expense category/,
    );
    expect(() => planImport(db, quoted, mapping({ amountMode: "signed", amount: null }), now)).toThrow(
      /amount column/,
    );
    expect(() => planImport(db, "x".repeat(2_000_001), mapping(), now)).toThrow(/too big/);
  });
});

describe("commitImport", () => {
  it("imports the good rows with rates, then skips them on re-import", async () => {
    const fetchRange = vi.fn(async () => [{ date: "2026-10-01", usdInrMicro: 96_000_000 }]);
    const result = await commitImport(db, quoted, mapping(), {
      filename: "statement.csv",
      includePossibleDuplicates: false,
      fetchRange,
      now,
    });
    expect(result).toMatchObject({ imported: 5, skipped: 1 });
    expect(fetchRange).toHaveBeenCalledWith("2026-09-15", "2026-10-05");
    const rows = db.select().from(transactions).orderBy(transactions.date).all();
    expect(rows.map((r) => [r.date, r.amountMinor, r.fxRateMicro, r.importId])).toEqual([
      ["2026-09-15", 32_000_00, 95_000_000, result.importId],
      ["2026-10-01", 1_50_000_00, 96_000_000, result.importId],
      ["2026-10-02", 450_00, 96_000_000, result.importId],
      ["2026-10-02", 450_00, 96_000_000, result.importId],
      ["2026-10-05", 649_00, 96_000_000, result.importId],
    ]);

    // Same file again: everything is already there.
    const plan = planImport(db, quoted, mapping(), now);
    expect(plan.counts).toMatchObject({ ready: 0, duplicate: 5 });
    await expect(
      commitImport(db, quoted, mapping(), {
        filename: "statement.csv",
        includePossibleDuplicates: false,
        now,
      }),
    ).rejects.toThrow(/Nothing to import/);
  });

  it("flags rows that look like ones entered by hand, and imports them only if asked", async () => {
    db.insert(transactions)
      .values({
        date: "2026-10-05",
        kind: "expense",
        amountMinor: 649_00,
        currency: "INR",
        fxRateMicro: 1,
        categoryId: other,
      })
      .run();
    expect(planImport(db, quoted, mapping(), now).counts["possible-duplicate"]).toBe(1);
    const skip = await commitImport(db, quoted, mapping(), {
      filename: "a.csv",
      includePossibleDuplicates: false,
      now,
    });
    expect(skip.imported).toBe(4);
    undoImport(db, skip.importId);
    const take = await commitImport(db, quoted, mapping(), {
      filename: "a.csv",
      includePossibleDuplicates: true,
      now,
    });
    expect(take.imported).toBe(5);
  });

  it("adds tags, saves the mapping by name, and lists imports", async () => {
    const csv = "date,note,amount,tags\n2026-10-02,Trip dinner,-1200,goa; trip";
    const m = mapping({
      dateOrder: "YMD",
      amountMode: "signed",
      amount: 2,
      debit: null,
      credit: null,
      tags: 3,
    });
    const r = await commitImport(db, csv, m, {
      filename: "x.csv",
      includePossibleDuplicates: false,
      saveAs: "My bank",
      now,
    });
    const t = db.select().from(transactions).get()!;
    expect(
      tagsFor(db, [t.id])
        .get(t.id)
        ?.map((x) => x.name),
    ).toEqual(["goa", "trip"]);
    expect(listMappings(db)).toMatchObject([{ name: "My bank", config: { tags: 3 } }]);
    // Saving again under the same name updates it.
    await commitImport(
      db,
      csv.replace("1200", "1300"),
      { ...m, description: 1 },
      { filename: "y.csv", includePossibleDuplicates: true, saveAs: "My bank", now },
    );
    expect(listMappings(db)).toHaveLength(1);
    expect(listImports(db).map((i) => [i.filename, i.importedCount, i.remaining, i.mapping])).toEqual([
      ["y.csv", 1, 1, "My bank"],
      ["x.csv", 1, 1, "My bank"],
    ]);
    expect(r.importId).toBeGreaterThan(0);
  });

  it("needs an exchange rate", async () => {
    db.delete(fxRates).run();
    await expect(
      commitImport(db, quoted, mapping(), { filename: "a.csv", includePossibleDuplicates: false, now }),
    ).rejects.toThrow(/No exchange rate/);
    expect(db.select().from(imports).all()).toEqual([]);
  });
});

describe("undoImport", () => {
  it("removes exactly what the import added", async () => {
    db.insert(transactions)
      .values({
        date: "2026-10-20",
        kind: "expense",
        amountMinor: 1,
        currency: "INR",
        fxRateMicro: 1,
        categoryId: other,
      })
      .run();
    const r = await commitImport(db, quoted, mapping(), {
      filename: "a.csv",
      includePossibleDuplicates: false,
      now,
    });
    expect(undoImport(db, r.importId)).toBe(5);
    expect(db.select().from(transactions).all()).toHaveLength(1);
    expect(listImports(db)).toEqual([]);
    expect(() => undoImport(db, r.importId)).toThrow(/no longer exists/);
  });
});
