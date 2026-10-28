/**
 * CSV import: check every row against a mapping (planImport), then add the good
 * ones (commitImport). Re-importing the same file adds nothing twice: each row
 * gets a fingerprint stored in transactions.import_hash (unique). Imports can be
 * undone as a whole.
 *
 * Imports may add to locked past months: bringing in old bank history is the
 * point, and locks guard against accidental edits rather than deliberate imports.
 */
import { createHash } from "node:crypto";
import { desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { categories, importMappings, imports, paymentMethods, transactions } from "@/db/schema";
import { parseCsv } from "@/lib/csv/csv";
import { ymOf } from "@/lib/dates";
import { UserError, parseInput } from "@/lib/errors";
import { closestRate, storeFetchedRate } from "@/lib/fx-rates";
import type { RatePoint } from "@/lib/fx";
import { isMonthLocked } from "@/lib/months";
import { setTags } from "@/lib/transactions/transactions";
import { mappingSchema, readRow, type Mapping, type RowValues } from "./mapping";

export const MAX_CSV_CHARS = 2_000_000;
export const MAX_ROWS = 10_000;

export type RowStatus = "ready" | "duplicate" | "possible-duplicate" | "error";

export interface PlannedRow {
  /** Line in the file (1-based, counting the header). */
  line: number;
  status: RowStatus;
  reason?: string;
  values?: RowValues & {
    categoryId: number;
    categoryName: string;
    categoryGuessed: boolean;
    methodId: number | null;
  };
  hash?: string;
  /** Lands in a past month that's locked. */
  locked?: boolean;
}

export interface ImportPlan {
  rows: PlannedRow[];
  counts: Record<RowStatus, number> & { total: number; locked: number; guessedCategory: number };
}

/** Parse and validate the CSV text and mapping. Throws a UserError for unusable input. */
export function readCsv(csvText: unknown, mappingInput: unknown): { rows: string[][]; mapping: Mapping } {
  if (typeof csvText !== "string" || !csvText.trim()) throw new UserError("Choose a CSV file first.");
  if (csvText.length > MAX_CSV_CHARS)
    throw new UserError("That file is too big. Split it into files under 2 MB.");
  const mapping = parseInput(mappingSchema, mappingInput);
  const all = parseCsv(csvText, mapping.delimiter);
  const rows = mapping.hasHeader ? all.slice(1) : all;
  if (rows.length === 0) throw new UserError("The file has no rows to import.");
  if (rows.length > MAX_ROWS)
    throw new UserError(`That's more than ${MAX_ROWS.toLocaleString("en-IN")} rows. Split the file.`);
  return { rows, mapping };
}

/** Stable fingerprint of a row; `n` tells identical rows in the same file apart. */
export function rowHash(v: RowValues, n: number): string {
  return createHash("sha256")
    .update([v.date, v.kind, v.amount, v.currency, v.note ?? "", n].join("\u001f"))
    .digest("hex");
}

export function planImport(db: Db, csvText: unknown, mappingInput: unknown, now?: Date): ImportPlan {
  const { rows, mapping } = readCsv(csvText, mappingInput);

  const cats = db.select().from(categories).all();
  const defaults = {
    expense: cats.find((c) => c.id === mapping.defaultExpenseCategoryId && c.kind === "expense"),
    income: cats.find((c) => c.id === mapping.defaultIncomeCategoryId && c.kind === "income"),
  };
  if (!defaults.expense) throw new UserError("Choose an expense category for spending rows.");
  if (!defaults.income) throw new UserError("Choose an income category for income rows.");
  const byName = (kind: string, name: string) =>
    cats.find((c) => c.kind === kind && !c.archived && c.name.toLowerCase() === name.toLowerCase());
  const methods = db.select().from(paymentMethods).all();
  const methodByName = (name: string) =>
    methods.find((m) => !m.archived && m.name.toLowerCase() === name.toLowerCase());

  const seen = new Map<string, number>();
  const planned: PlannedRow[] = rows.map((row, i) => {
    const line = i + 1 + (mapping.hasHeader ? 1 : 0);
    const read = readRow(row, mapping);
    if ("error" in read) return { line, status: "error", reason: read.error };
    const v = read.values;
    const matched = v.categoryText ? byName(v.kind, v.categoryText) : undefined;
    const category = matched ?? defaults[v.kind]!;
    const key = [v.date, v.kind, v.amount, v.currency, v.note ?? ""].join("|");
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return {
      line,
      status: "ready",
      hash: rowHash(v, n),
      locked: false,
      values: {
        ...v,
        categoryId: category.id,
        categoryName: category.name,
        categoryGuessed: !matched,
        methodId: (v.methodText ? methodByName(v.methodText)?.id : undefined) ?? mapping.defaultMethodId,
      },
    };
  });

  // Already imported (same fingerprint), or entered by hand with the same date, amount and type.
  const ready = planned.filter((p) => p.status === "ready");
  const hashes = new Set(
    ready.length
      ? db
          .select({ h: transactions.importHash })
          .from(transactions)
          .where(
            inArray(
              transactions.importHash,
              ready.map((p) => p.hash!),
            ),
          )
          .all()
          .map((r) => r.h)
      : [],
  );
  const manualKeys = new Set(
    db
      .select({
        date: transactions.date,
        kind: transactions.kind,
        amount: transactions.amountMinor,
        currency: transactions.currency,
      })
      .from(transactions)
      .where(isNull(transactions.importHash))
      .all()
      .map((t) => `${t.date}|${t.kind}|${t.amount}|${t.currency}`),
  );
  const lockedCache = new Map<string, boolean>();
  for (const p of ready) {
    const v = p.values!;
    if (hashes.has(p.hash!)) {
      p.status = "duplicate";
      p.reason = "Already imported.";
    } else if (manualKeys.has(`${v.date}|${v.kind}|${v.amount}|${v.currency}`)) {
      p.status = "possible-duplicate";
      p.reason = "A transaction with the same date, type and amount already exists.";
    }
    const ym = ymOf(v.date);
    if (!lockedCache.has(ym)) lockedCache.set(ym, isMonthLocked(db, ym, now));
    p.locked = lockedCache.get(ym);
  }

  const count = (s: RowStatus) => planned.filter((p) => p.status === s).length;
  return {
    rows: planned,
    counts: {
      total: planned.length,
      ready: count("ready"),
      duplicate: count("duplicate"),
      "possible-duplicate": count("possible-duplicate"),
      error: count("error"),
      locked: planned.filter((p) => p.locked && p.status !== "error" && p.status !== "duplicate").length,
      guessedCategory: planned.filter((p) => p.values?.categoryGuessed && p.status !== "error").length,
    },
  };
}

export interface CommitOptions {
  filename: string;
  /** Also import rows that look like ones entered by hand. */
  includePossibleDuplicates: boolean;
  /** Save the mapping under this name for next time. */
  saveAs?: string | null;
  /** Fetch rates for a date range in one go (Frankfurter); omitted when auto-fetch is off. */
  fetchRange?: (start: string, end: string) => Promise<RatePoint[]>;
  now?: Date;
}

export async function commitImport(
  db: Db,
  csvText: unknown,
  mappingInput: unknown,
  opts: CommitOptions,
): Promise<{ importId: number; imported: number; skipped: number }> {
  const plan = planImport(db, csvText, mappingInput, opts.now);
  const take = plan.rows.filter(
    (p) => p.status === "ready" || (opts.includePossibleDuplicates && p.status === "possible-duplicate"),
  );
  if (take.length === 0) throw new UserError("Nothing to import: every row is a duplicate or has a problem.");
  const filename = z.string().trim().min(1).max(200).catch("import.csv").parse(opts.filename);
  const saveAs = opts.saveAs?.trim().slice(0, 60) || null;

  // One request for the whole date range, then each row uses the closest stored rate.
  const dates = take.map((p) => p.values!.date).sort();
  if (opts.fetchRange) {
    try {
      for (const point of await opts.fetchRange(dates[0], dates.at(-1)!)) storeFetchedRate(db, point);
    } catch (err) {
      console.warn("[import] couldn't fetch exchange rates:", (err as Error).message);
    }
  }
  const rates = new Map(dates.map((d) => [d, closestRate(db, d)]));
  if ([...rates.values()].some((r) => r === null)) {
    throw new UserError(
      "No exchange rate is saved yet. Add one under Settings → Exchange rates, then import again.",
    );
  }

  return db.transaction((tx) => {
    let mappingId: number | null = null;
    if (saveAs) {
      const config = mappingSchema.parse(mappingInput);
      mappingId = tx
        .insert(importMappings)
        .values({ name: saveAs, config })
        .onConflictDoUpdate({ target: importMappings.name, set: { config } })
        .returning({ id: importMappings.id })
        .get().id;
    }
    const importId = tx
      .insert(imports)
      .values({ filename, mappingId, rowCount: plan.counts.total, importedCount: 0 })
      .returning({ id: imports.id })
      .get().id;

    let imported = 0;
    for (const p of take) {
      const v = p.values!;
      const row = tx
        .insert(transactions)
        .values({
          date: v.date,
          kind: v.kind,
          amountMinor: v.amount,
          currency: v.currency,
          fxRateMicro: rates.get(v.date)!,
          categoryId: v.categoryId,
          paymentMethodId: v.methodId,
          note: v.note,
          importId,
          importHash: p.hash,
        })
        .onConflictDoNothing()
        .returning({ id: transactions.id })
        .get();
      if (!row) continue;
      if (v.tags.length) setTags(tx, row.id, v.tags);
      imported++;
    }
    tx.update(imports).set({ importedCount: imported }).where(eq(imports.id, importId)).run();
    return { importId, imported, skipped: plan.counts.total - imported };
  });
}

/** Remove everything an import added. */
export function undoImport(db: Db, importId: number): number {
  return db.transaction((tx) => {
    const found = tx.select().from(imports).where(eq(imports.id, importId)).get();
    if (!found) throw new UserError("That import no longer exists.");
    const removed = tx.delete(transactions).where(eq(transactions.importId, importId)).run().changes;
    tx.delete(imports).where(eq(imports.id, importId)).run();
    return removed;
  });
}

export function listImports(db: Db, limit = 20) {
  return db
    .select({
      id: imports.id,
      filename: imports.filename,
      rowCount: imports.rowCount,
      importedCount: imports.importedCount,
      createdAt: imports.createdAt,
      mapping: importMappings.name,
      // Rows still present (some may have been deleted by hand since).
      remaining: sql<number>`(select count(*) from ${transactions} where ${transactions.importId} = ${imports.id})`,
    })
    .from(imports)
    .leftJoin(importMappings, eq(importMappings.id, imports.mappingId))
    .orderBy(desc(imports.createdAt), desc(imports.id))
    .limit(limit)
    .all();
}

export function listMappings(db: Db): { id: number; name: string; config: Mapping }[] {
  return db
    .select()
    .from(importMappings)
    .orderBy(importMappings.name)
    .all()
    .flatMap((m) => {
      const parsed = mappingSchema.safeParse(m.config);
      return parsed.success ? [{ id: m.id, name: m.name, config: parsed.data }] : [];
    });
}

export function deleteMapping(db: Db, id: number): void {
  db.delete(importMappings).where(eq(importMappings.id, id)).run();
}
