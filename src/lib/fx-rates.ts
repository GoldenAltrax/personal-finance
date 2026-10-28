/**
 * Stored USD→INR rates (the `fx_rates` table) and how a transaction's rate is chosen.
 *
 * Order of preference for a date D:
 *   1. A manual rate for exactly D.
 *   2. A stored rate that already answers D: one for D itself, or an earlier
 *      business day's rate fetched after D was over (weekends and holidays),
 *      or one fetched in the last few hours (today's rate may not be out yet).
 *   3. A fresh fetch from Frankfurter, if FX_AUTO_FETCH is on.
 *   4. The closest stored rate, so a network outage never blocks data entry.
 * Manual rates always win over fetched ones and are never overwritten.
 */
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { fxRates } from "@/db/schema";
import { daysBetween, isIsoDate, todayIso } from "./dates";
import { UserError, parseInput } from "./errors";
import { parseRate, type RatePoint } from "./fx";
import { fetchUsdInrRate } from "./fx-api";

export type StoredRate = typeof fxRates.$inferSelect;

/** How long a "not yet published" answer for a recent date is trusted before asking again. */
const RECENT_TTL_MS = 6 * 60 * 60 * 1000;
/** Longest gap a business-day rate can cover (a long weekend plus a holiday). */
const MAX_GAP_DAYS = 4;

export interface ResolveOptions {
  autoFetch: boolean;
  now?: Date;
  fetchRate?: (date: string | "latest") => Promise<RatePoint>;
}

/** Save a rate fetched from the ECB, unless a manual rate exists for that date. */
export function storeFetchedRate(db: Db, point: RatePoint, now: Date = new Date()): void {
  db.insert(fxRates)
    .values({ date: point.date, usdInrMicro: point.usdInrMicro, source: "ecb", fetchedAt: now })
    .onConflictDoUpdate({
      target: fxRates.date,
      set: { usdInrMicro: point.usdInrMicro, fetchedAt: now },
      setWhere: sql`${fxRates.source} = 'ecb'`,
    })
    .run();
}

function latestOnOrBefore(db: Db, date: string): StoredRate | undefined {
  return db.select().from(fxRates).where(lte(fxRates.date, date)).orderBy(desc(fxRates.date)).limit(1).get();
}

function answers(row: StoredRate, date: string, now: Date): boolean {
  if (row.date === date) return true;
  if (daysBetween(row.date, date) > MAX_GAP_DAYS) return false;
  return todayIso(row.fetchedAt) > date || now.getTime() - row.fetchedAt.getTime() < RECENT_TTL_MS;
}

/** The latest stored rate on or before `date`, else the earliest after it; null when none are stored. */
export function closestRate(db: Db, date: string): number | null {
  const before = latestOnOrBefore(db, date);
  if (before) return before.usdInrMicro;
  const after = db.select().from(fxRates).where(gte(fxRates.date, date)).orderBy(fxRates.date).limit(1).get();
  return after?.usdInrMicro ?? null;
}

/** INR per USD × 1e6 to use for a transaction dated `date`. */
export async function resolveRate(db: Db, date: string, opts: ResolveOptions): Promise<number> {
  const now = opts.now ?? new Date();
  const today = todayIso(now);
  // Rates for future-dated entries are today's best guess.
  const target = date > today ? today : date;

  const stored = latestOnOrBefore(db, target);
  if (stored && answers(stored, target, now)) return stored.usdInrMicro;

  if (opts.autoFetch) {
    try {
      const fetchRate = opts.fetchRate ?? fetchUsdInrRate;
      const point = await fetchRate(target === today ? "latest" : target);
      storeFetchedRate(db, point, now);
      // Re-read: a manual rate for that date takes precedence over what was fetched.
      return db.select().from(fxRates).where(eq(fxRates.date, point.date)).get()!.usdInrMicro;
    } catch (err) {
      console.warn(`[fx] couldn't fetch the USD→INR rate for ${target}:`, (err as Error).message);
    }
  }

  const fallback = closestRate(db, target);
  if (fallback !== null) return fallback;
  throw new UserError(
    opts.autoFetch
      ? "Couldn't get an exchange rate for that date. Enter one under Exchange rate, or add one in Settings."
      : "No exchange rate saved yet. Enter one under Exchange rate, or add one in Settings → Exchange rates.",
  );
}

// ---------------------------------------------------------------- manual rates (settings page)

export const manualRateSchema = z.object({
  date: z.string().refine(isIsoDate, "Enter a valid date."),
  rate: z.string().transform((s, ctx) => {
    const micro = parseRate(s);
    if (micro === null || micro < 1_000_000 || micro > 1_000_000_000) {
      ctx.addIssue({ code: "custom", message: "Enter the rate as INR per 1 USD, e.g. 95.18." });
      return z.NEVER;
    }
    return micro;
  }),
});

export function saveManualRate(db: Db, input: unknown, now: Date = new Date()): StoredRate {
  const { date, rate } = parseInput(manualRateSchema, input);
  return db
    .insert(fxRates)
    .values({ date, usdInrMicro: rate, source: "manual", fetchedAt: now })
    .onConflictDoUpdate({
      target: fxRates.date,
      set: { usdInrMicro: rate, source: "manual", fetchedAt: now },
    })
    .returning()
    .get();
}

/** Remove a manual rate. Fetched rates are just a cache and aren't listed for deletion. */
export function deleteManualRate(db: Db, date: string): void {
  if (!isIsoDate(date)) throw new UserError("Invalid request.");
  db.delete(fxRates)
    .where(and(eq(fxRates.date, date), eq(fxRates.source, "manual")))
    .run();
}

export function listRates(db: Db, { limit = 30 } = {}): StoredRate[] {
  return db.select().from(fxRates).orderBy(desc(fxRates.date)).limit(limit).all();
}

export function latestRate(db: Db): StoredRate | undefined {
  return db.select().from(fxRates).orderBy(desc(fxRates.date)).limit(1).get();
}
