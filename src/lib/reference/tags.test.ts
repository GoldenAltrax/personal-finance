import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { categories, transactionTags, transactions } from "@/db/schema";
import { createTag, deleteTag, listTags, listTagsWithUsage, renameTag } from "./tags";

let db: AppDatabase;
beforeEach(() => {
  db = createTestDb();
});

describe("tags", () => {
  it("normalises whitespace and sorts ignoring case", () => {
    createTag(db, { name: "  work   trip " });
    createTag(db, { name: "Annual" });
    createTag(db, { name: "bills" });
    expect(listTags(db).map((t) => t.name)).toEqual(["Annual", "bills", "work trip"]);
  });

  it.each([
    ["", /required/],
    ["a,b", /commas/],
    ["x".repeat(31), /at most 30/],
  ])("rejects %j", (name, message) => {
    expect(() => createTag(db, { name })).toThrow(message);
  });

  it("rejects duplicates on create and rename", () => {
    const a = createTag(db, { name: "Work" });
    createTag(db, { name: "Home" });
    expect(() => createTag(db, { name: "work" })).toThrow(/already exists/);
    expect(() => renameTag(db, a.id, { name: "HOME" })).toThrow(/already exists/);
    expect(renameTag(db, a.id, { name: "work" }).name).toBe("work");
  });

  it("deleting a tag untags transactions but keeps them", () => {
    const tag = createTag(db, { name: "trip" });
    const cat = db.insert(categories).values({ name: "Travel", kind: "expense" }).returning().get();
    const txn = db
      .insert(transactions)
      .values({
        date: "2026-10-01",
        kind: "expense",
        amountMinor: 1,
        currency: "USD",
        fxRateMicro: 1,
        categoryId: cat.id,
      })
      .returning()
      .get();
    db.insert(transactionTags).values({ transactionId: txn.id, tagId: tag.id }).run();
    expect(listTagsWithUsage(db)[0].transactionCount).toBe(1);

    deleteTag(db, tag.id);
    expect(listTags(db)).toHaveLength(0);
    expect(db.select().from(transactionTags).all()).toHaveLength(0);
    expect(db.select().from(transactions).all()).toHaveLength(1);
  });
});
