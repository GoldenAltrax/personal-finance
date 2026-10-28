/**
 * Creating, editing and deleting transactions.
 *
 * Amounts are entered in either currency and stored as-is (minor units), with
 * the USD→INR rate for the transaction's date so it can always be shown in both.
 * Past months are locked; see lib/months.ts.
 */
import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  CURRENCIES,
  TXN_KINDS,
  categories,
  paymentMethods,
  tags,
  transactionTags,
  transactions,
} from "@/db/schema";
import { isIsoDate, ymOf } from "@/lib/dates";
import { UserError, parseInput } from "@/lib/errors";
import { parseRate } from "@/lib/fx";
import { parseAmount } from "@/lib/money";
import { assertMonthEditable } from "@/lib/months";
import { tagSchema } from "@/lib/reference/tags";

export const NOTE_MAX = 200;
export const MAX_TAGS = 10;

export type Transaction = typeof transactions.$inferSelect;

const emptyToNull = (v: unknown) => (v === "" || v === undefined || v === null ? null : v);

/** "food, Goa trip ,food" → ["food", "Goa trip"]. Same rules as the tags settings page. */
const tagListSchema = z
  .string()
  .optional()
  .transform((raw, ctx) => {
    const seen = new Map<string, string>();
    for (const part of (raw ?? "").split(",")) {
      if (!part.trim()) continue;
      const parsed = tagSchema.shape.name.safeParse(part);
      if (!parsed.success) {
        ctx.addIssue({ code: "custom", message: parsed.error.issues[0].message });
        return z.NEVER;
      }
      seen.set(parsed.data.toLowerCase(), seen.get(parsed.data.toLowerCase()) ?? parsed.data);
    }
    if (seen.size > MAX_TAGS) {
      ctx.addIssue({ code: "custom", message: `Use at most ${MAX_TAGS} tags.` });
      return z.NEVER;
    }
    return [...seen.values()];
  });

export const transactionInputSchema = z.object({
  kind: z.enum(TXN_KINDS, "Choose income or expense."),
  amount: z.string("Enter an amount.").transform((s, ctx) => {
    const minor = parseAmount(s);
    if (minor === null || minor === 0) {
      ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero, like 250 or 1,299.50." });
      return z.NEVER;
    }
    return minor;
  }),
  currency: z.enum(CURRENCIES, "Choose a currency."),
  date: z.string("Enter a date.").refine(isIsoDate, "Enter a valid date."),
  categoryId: z.coerce.number("Choose a category.").int().positive("Choose a category."),
  paymentMethodId: z.preprocess(emptyToNull, z.coerce.number().int().positive().nullable()),
  note: z
    .string()
    .optional()
    .transform((s) => s?.trim().replace(/\s+/g, " ") || null)
    .pipe(z.string().max(NOTE_MAX, `Notes must be at most ${NOTE_MAX} characters.`).nullable()),
  tags: tagListSchema,
  // Optional manual override, INR per 1 USD. Empty means "look it up".
  fxRate: z.preprocess(
    emptyToNull,
    z
      .string()
      .nullable()
      .transform((s, ctx) => {
        if (s === null) return null;
        const micro = parseRate(s);
        if (micro === null || micro < 1_000_000 || micro > 1_000_000_000) {
          ctx.addIssue({ code: "custom", message: "Enter the exchange rate as INR per 1 USD, e.g. 95.18." });
          return z.NEVER;
        }
        return micro;
      }),
  ),
});

export type TransactionInput = z.output<typeof transactionInputSchema>;
export const TRANSACTION_FIELDS = Object.keys(transactionInputSchema.shape) as (keyof TransactionInput)[];

export interface TransactionDeps {
  /** Looks up the USD→INR rate for a date (lib/fx-rates resolveRate in the app). */
  rateFor: (date: string) => Promise<number>;
  now?: Date;
}

function getTransactionRow(db: Db, id: number): Transaction {
  const row = db.select().from(transactions).where(eq(transactions.id, id)).get();
  if (!row) throw new UserError("That transaction no longer exists.");
  return row;
}

/** Category must match the kind and be active; an archived one is only allowed if it's already set. */
function checkReferences(db: Db, data: TransactionInput, existing?: Transaction) {
  const category = db.select().from(categories).where(eq(categories.id, data.categoryId)).get();
  if (!category) throw new UserError("Choose a category.");
  if (category.kind !== data.kind) {
    throw new UserError(`"${category.name}" is an ${category.kind} category. Pick one for ${data.kind}.`);
  }
  if (category.archived && existing?.categoryId !== category.id) {
    throw new UserError(`"${category.name}" is archived. Restore it in Settings to use it again.`);
  }

  if (data.paymentMethodId !== null) {
    const method = db.select().from(paymentMethods).where(eq(paymentMethods.id, data.paymentMethodId)).get();
    if (!method) throw new UserError("That payment method no longer exists.");
    if (method.archived && existing?.paymentMethodId !== method.id) {
      throw new UserError(`"${method.name}" is archived. Restore it in Settings to use it again.`);
    }
  }
}

/** Replace a transaction's tags, creating any that don't exist yet (matched ignoring case). */
export function setTags(db: Db, transactionId: number, names: string[]) {
  db.delete(transactionTags).where(eq(transactionTags.transactionId, transactionId)).run();
  for (const name of names) {
    const tag =
      db
        .select()
        .from(tags)
        .where(sql`lower(${tags.name}) = lower(${name})`)
        .get() ?? db.insert(tags).values({ name }).returning().get();
    db.insert(transactionTags).values({ transactionId, tagId: tag.id }).onConflictDoNothing().run();
  }
}

function values(data: TransactionInput, fxRateMicro: number) {
  return {
    kind: data.kind,
    amountMinor: data.amount,
    currency: data.currency,
    date: data.date,
    categoryId: data.categoryId,
    paymentMethodId: data.paymentMethodId,
    note: data.note,
    fxRateMicro,
  };
}

export async function createTransaction(db: Db, input: unknown, deps: TransactionDeps): Promise<Transaction> {
  const data = parseInput(transactionInputSchema, input);
  checkReferences(db, data);
  assertMonthEditable(db, ymOf(data.date), deps.now);
  const rate = data.fxRate ?? (await deps.rateFor(data.date));

  return db.transaction((tx) => {
    const row = tx.insert(transactions).values(values(data, rate)).returning().get();
    setTags(tx, row.id, data.tags);
    return row;
  });
}

export async function updateTransaction(
  db: Db,
  id: number,
  input: unknown,
  deps: TransactionDeps,
): Promise<Transaction> {
  const data = parseInput(transactionInputSchema, input);
  const existing = getTransactionRow(db, id);
  checkReferences(db, data, existing);
  assertMonthEditable(db, ymOf(existing.date), deps.now);
  assertMonthEditable(db, ymOf(data.date), deps.now);
  // Keep the original rate unless the date moved or a rate was typed in.
  const rate =
    data.fxRate ?? (data.date === existing.date ? existing.fxRateMicro : await deps.rateFor(data.date));

  return db.transaction((tx) => {
    const row = tx
      .update(transactions)
      .set(values(data, rate))
      .where(eq(transactions.id, id))
      .returning()
      .get();
    setTags(tx, id, data.tags);
    return row;
  });
}

export function deleteTransaction(db: Db, id: number, now?: Date): void {
  const existing = getTransactionRow(db, id);
  assertMonthEditable(db, ymOf(existing.date), now);
  db.delete(transactions).where(eq(transactions.id, id)).run();
}

/** Tag names per transaction, sorted ignoring case. */
export function tagsFor(db: Db, ids: number[]): Map<number, { id: number; name: string }[]> {
  const out = new Map<number, { id: number; name: string }[]>();
  if (ids.length === 0) return out;
  const rows = db
    .select({ transactionId: transactionTags.transactionId, id: tags.id, name: tags.name })
    .from(transactionTags)
    .innerJoin(tags, eq(tags.id, transactionTags.tagId))
    .where(inArray(transactionTags.transactionId, ids))
    .orderBy(sql`lower(${tags.name})`)
    .all();
  for (const { transactionId, ...tag } of rows) {
    const list = out.get(transactionId) ?? [];
    list.push(tag);
    out.set(transactionId, list);
  }
  return out;
}
