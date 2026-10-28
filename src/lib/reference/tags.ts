/**
 * Free-form tags. Names are unique ignoring case and can't contain commas, so a
 * comma-separated tag field can round-trip. Deleting a tag removes it from
 * transactions (ON DELETE CASCADE); the transactions themselves stay.
 */
import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { tags, transactionTags } from "@/db/schema";
import { UserError, parseInput } from "@/lib/errors";

export const TAG_NAME_MAX = 30;

export const tagSchema = z.object({
  name: z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(1, "Name is required.")
        .max(TAG_NAME_MAX, `Tags must be at most ${TAG_NAME_MAX} characters.`)
        .refine((s) => !s.includes(","), "Tags can't contain commas."),
    ),
});

export type Tag = typeof tags.$inferSelect;
export type TagWithUsage = Tag & { transactionCount: number };

export function listTags(db: Db): Tag[] {
  return db
    .select()
    .from(tags)
    .orderBy(asc(sql`lower(${tags.name})`))
    .all();
}

export function listTagsWithUsage(db: Db): TagWithUsage[] {
  const counts = new Map(
    db
      .select({ id: transactionTags.tagId, n: count() })
      .from(transactionTags)
      .groupBy(transactionTags.tagId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  return listTags(db).map((t) => ({ ...t, transactionCount: counts.get(t.id) ?? 0 }));
}

function getTag(db: Db, id: number): Tag {
  const row = db.select().from(tags).where(eq(tags.id, id)).get();
  if (!row) throw new UserError("That tag no longer exists.");
  return row;
}

function findTagByName(db: Db, name: string, exceptId?: number) {
  return db
    .select()
    .from(tags)
    .where(
      and(
        sql`lower(${tags.name}) = lower(${name})`,
        exceptId === undefined ? undefined : ne(tags.id, exceptId),
      ),
    )
    .get();
}

export function createTag(db: Db, input: unknown): Tag {
  const { name } = parseInput(tagSchema, input);
  return db.transaction((tx) => {
    if (findTagByName(tx, name)) throw new UserError(`The tag "${name}" already exists.`);
    return tx.insert(tags).values({ name }).returning().get();
  });
}

export function renameTag(db: Db, id: number, input: unknown): Tag {
  const { name } = parseInput(tagSchema, input);
  return db.transaction((tx) => {
    getTag(tx, id);
    if (findTagByName(tx, name, id)) throw new UserError(`The tag "${name}" already exists.`);
    return tx.update(tags).set({ name }).where(eq(tags.id, id)).returning().get();
  });
}

export function deleteTag(db: Db, id: number): void {
  getTag(db, id);
  db.delete(tags).where(eq(tags.id, id)).run();
}
