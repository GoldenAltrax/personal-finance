/**
 * Categories: editable, coloured, with an icon, ordered per kind. A category
 * that has transactions or recurring rules can only be archived, not deleted,
 * so history keeps its labels.
 */
import { and, asc, count, eq, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { categories, recurringRules, transactions, TXN_KINDS, type TxnKind } from "@/db/schema";
import { UserError, parseInput } from "@/lib/errors";
import { HEX_COLOR_RE, ICON_NAMES, type IconName } from "./appearance";

export const CATEGORY_NAME_MAX = 40;

const appearance = {
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(CATEGORY_NAME_MAX, `Name must be at most ${CATEGORY_NAME_MAX} characters.`),
  color: z.string().trim().toLowerCase().regex(HEX_COLOR_RE, "Pick a colour."),
  icon: z.enum(ICON_NAMES, { error: "Pick an icon." }),
};
export const createCategorySchema = z.object({
  ...appearance,
  kind: z.enum(TXN_KINDS, { error: "Choose expense or income." }),
});
// The kind is fixed after creation so existing transactions never end up in a category of the other kind.
export const updateCategorySchema = z.object(appearance);

export type Category = typeof categories.$inferSelect;
export type CategoryWithUsage = Category & { transactionCount: number; ruleCount: number };

export function listCategories(db: Db): Category[] {
  return db
    .select()
    .from(categories)
    .orderBy(asc(categories.kind), asc(categories.sortOrder), asc(categories.name))
    .all();
}

export function listCategoriesWithUsage(db: Db): CategoryWithUsage[] {
  const txnCounts = new Map(
    db
      .select({ id: transactions.categoryId, n: count() })
      .from(transactions)
      .groupBy(transactions.categoryId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  const ruleCounts = new Map(
    db
      .select({ id: recurringRules.categoryId, n: count() })
      .from(recurringRules)
      .groupBy(recurringRules.categoryId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  return listCategories(db).map((c) => ({
    ...c,
    transactionCount: txnCounts.get(c.id) ?? 0,
    ruleCount: ruleCounts.get(c.id) ?? 0,
  }));
}

function getCategory(db: Db, id: number): Category {
  const row = db.select().from(categories).where(eq(categories.id, id)).get();
  if (!row) throw new UserError("That category no longer exists.");
  return row;
}

function assertNameFree(db: Db, name: string, kind: TxnKind, exceptId?: number) {
  const clash = db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.kind, kind),
        sql`lower(${categories.name}) = lower(${name})`,
        exceptId === undefined ? undefined : ne(categories.id, exceptId),
      ),
    )
    .get();
  if (clash) throw new UserError(`There's already an ${kind} category called "${name}".`);
}

export function createCategory(db: Db, input: unknown): Category {
  const data = parseInput(createCategorySchema, input);
  return db.transaction((tx) => {
    assertNameFree(tx, data.name, data.kind);
    const last = tx
      .select({ n: max(categories.sortOrder) })
      .from(categories)
      .where(eq(categories.kind, data.kind))
      .get();
    return tx
      .insert(categories)
      .values({ ...data, sortOrder: (last?.n ?? -1) + 1 })
      .returning()
      .get();
  });
}

export function updateCategory(db: Db, id: number, input: unknown): Category {
  const data = parseInput(updateCategorySchema, input);
  return db.transaction((tx) => {
    const existing = getCategory(tx, id);
    assertNameFree(tx, data.name, existing.kind, id);
    return tx.update(categories).set(data).where(eq(categories.id, id)).returning().get();
  });
}

export function setCategoryArchived(db: Db, id: number, archived: boolean): void {
  getCategory(db, id);
  db.update(categories).set({ archived }).where(eq(categories.id, id)).run();
}

export function deleteCategory(db: Db, id: number): void {
  db.transaction((tx) => {
    getCategory(tx, id);
    const used =
      (tx.select({ n: count() }).from(transactions).where(eq(transactions.categoryId, id)).get()?.n ?? 0) +
      (tx.select({ n: count() }).from(recurringRules).where(eq(recurringRules.categoryId, id)).get()?.n ?? 0);
    if (used > 0) throw new UserError("This category is in use. Archive it instead to keep your history.");
    // Budgets for the category go with it (ON DELETE CASCADE).
    tx.delete(categories).where(eq(categories.id, id)).run();
  });
}

/** Swap a category with its neighbour among the same kind, then renumber 0..n. */
export function moveCategory(db: Db, id: number, direction: "up" | "down"): void {
  db.transaction((tx) => {
    const target = getCategory(tx, id);
    const siblings = tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.kind, target.kind))
      .orderBy(asc(categories.sortOrder), asc(categories.name))
      .all()
      .map((r) => r.id);
    const i = siblings.indexOf(id);
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= siblings.length) return;
    [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
    siblings.forEach((sid, sortOrder) =>
      tx.update(categories).set({ sortOrder }).where(eq(categories.id, sid)).run(),
    );
  });
}

export const DEFAULT_CATEGORIES: { name: string; kind: TxnKind; icon: IconName; color: string }[] = [
  { kind: "expense", name: "Groceries", icon: "shopping-cart", color: "#22c55e" },
  { kind: "expense", name: "Dining out", icon: "utensils", color: "#f97316" },
  { kind: "expense", name: "Rent", icon: "house", color: "#6366f1" },
  { kind: "expense", name: "Utilities", icon: "zap", color: "#eab308" },
  { kind: "expense", name: "Phone & internet", icon: "wifi", color: "#0ea5e9" },
  { kind: "expense", name: "Transport", icon: "car", color: "#3b82f6" },
  { kind: "expense", name: "Health", icon: "heart-pulse", color: "#ef4444" },
  { kind: "expense", name: "Shopping", icon: "shirt", color: "#ec4899" },
  { kind: "expense", name: "Entertainment", icon: "film", color: "#a855f7" },
  { kind: "expense", name: "Subscriptions", icon: "repeat", color: "#8b5cf6" },
  { kind: "expense", name: "Travel", icon: "plane", color: "#06b6d4" },
  { kind: "expense", name: "Education", icon: "graduation-cap", color: "#14b8a6" },
  { kind: "expense", name: "Gifts", icon: "gift", color: "#f43f5e" },
  { kind: "expense", name: "Personal care", icon: "scissors", color: "#f59e0b" },
  { kind: "expense", name: "Insurance", icon: "shield-check", color: "#10b981" },
  { kind: "expense", name: "Other", icon: "ellipsis", color: "#64748b" },
  { kind: "income", name: "Salary", icon: "briefcase", color: "#22c55e" },
  { kind: "income", name: "Freelance", icon: "laptop", color: "#10b981" },
  { kind: "income", name: "Interest & dividends", icon: "trending-up", color: "#14b8a6" },
  { kind: "income", name: "Refunds", icon: "receipt", color: "#0ea5e9" },
  { kind: "income", name: "Gifts received", icon: "gift", color: "#f43f5e" },
  { kind: "income", name: "Other income", icon: "coins", color: "#64748b" },
];

/** Add any suggested categories that don't exist yet. Returns how many were added. */
export function addDefaultCategories(db: Db): number {
  return db.transaction((tx) => {
    const have = new Set(listCategories(tx).map((c) => `${c.kind}:${c.name.toLowerCase()}`));
    const missing = DEFAULT_CATEGORIES.filter((c) => !have.has(`${c.kind}:${c.name.toLowerCase()}`));
    for (const c of missing) createCategory(tx, c);
    return missing.length;
  });
}
