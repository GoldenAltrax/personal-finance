import { describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import {
  categories,
  paymentMethods,
  sessions,
  tags,
  transactionTags,
  transactions,
  users,
} from "@/db/schema";
import { parseCsv } from "@/lib/csv/csv";
import { fullExport, transactionsCsv } from "./export";

function seed() {
  const db = createTestDb();
  const food = db.insert(categories).values({ name: "Food", kind: "expense" }).returning().get().id;
  const card = db.insert(paymentMethods).values({ name: "Card" }).returning().get().id;
  const t1 = db
    .insert(transactions)
    .values({
      date: "2026-09-30",
      kind: "expense",
      amountMinor: 1_234_50,
      currency: "INR",
      fxRateMicro: 95_180_000,
      categoryId: food,
      paymentMethodId: card,
      note: '=HYPERLINK("http://evil")',
    })
    .returning()
    .get();
  db.insert(transactions)
    .values({
      date: "2026-10-01",
      kind: "expense",
      amountMinor: 20_00,
      currency: "USD",
      fxRateMicro: 95_000_000,
      categoryId: food,
      note: "ChatGPT, monthly",
    })
    .run();
  const tag = db.insert(tags).values({ name: "work" }).returning().get().id;
  db.insert(transactionTags).values({ transactionId: t1.id, tagId: tag }).run();
  db.insert(users).values({ username: "me", passwordHash: "$argon2id$secret" }).run();
  db.insert(sessions).values({ id: "abc", userId: 1, lastSeenAt: new Date(), expiresAt: new Date() }).run();
  return db;
}

describe("transactionsCsv", () => {
  it("exports both currencies exactly, with tags, and neutralises formulas", () => {
    const rows = parseCsv(transactionsCsv(seed()));
    expect(rows[0]).toEqual([
      "date",
      "type",
      "amount",
      "currency",
      "amount_inr",
      "amount_usd",
      "usd_inr_rate",
      "category",
      "payment_method",
      "note",
      "tags",
      "recurring",
      "imported",
    ]);
    expect(rows[1]).toEqual([
      "2026-09-30",
      "expense",
      "1234.50",
      "INR",
      "1234.50",
      "12.97",
      "95.18",
      "Food",
      "Card",
      '\'=HYPERLINK("http://evil")',
      "work",
      "",
      "",
    ]);
    expect(rows[2].slice(2, 7)).toEqual(["20.00", "USD", "1900.00", "20.00", "95.00"]);
    expect(rows[2][9]).toBe("ChatGPT, monthly");
  });

  it("filters by date range", () => {
    const db = seed();
    expect(parseCsv(transactionsCsv(db, { from: "2026-10-01" }))).toHaveLength(2);
    expect(parseCsv(transactionsCsv(db, { to: "2026-09-30" }))).toHaveLength(2);
    expect(parseCsv(transactionsCsv(db, { from: "2027-01-01" }))).toHaveLength(1);
  });
});

describe("fullExport", () => {
  it("includes your data and never login data", () => {
    const data = fullExport(seed(), new Date("2026-10-27T00:00:00Z"));
    expect(data.transactions).toHaveLength(2);
    expect(data.transactions[0]).toMatchObject({
      minor: 1_234_50,
      amount: "1234.50",
      category: "Food",
      tags: ["work"],
    });
    const json = JSON.stringify(data);
    expect(json).not.toContain("argon2");
    expect(json).not.toContain("passwordHash");
    expect(Object.keys(data)).not.toContain("users");
    expect(Object.keys(data)).not.toContain("sessions");
  });
});
