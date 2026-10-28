/**
 * Month locking. Past months are read-only so history can't drift by accident;
 * a month can be unlocked to fix something, then locked again.
 */
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { months } from "@/db/schema";
import { isMonthEditable, isYm, parseYm, todayIso, ymOf } from "./dates";
import { UserError } from "./errors";

const MONTH_NAMES = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** "2026-03" → "March 2026". */
export function formatYm(ym: string): string {
  const { year, month } = parseYm(ym);
  return MONTH_NAMES.format(new Date(Date.UTC(year, month - 1, 1)));
}

export function isMonthUnlocked(db: Db, ym: string): boolean {
  return (
    db.select({ unlocked: months.unlocked }).from(months).where(eq(months.ym, ym)).get()?.unlocked ?? false
  );
}

/** True when the month is in the past and hasn't been unlocked. */
export function isMonthLocked(db: Db, ym: string, now: Date = new Date()): boolean {
  const currentYm = ymOf(todayIso(now));
  return !isMonthEditable(ym, currentYm, ym < currentYm && isMonthUnlocked(db, ym));
}

export function assertMonthEditable(db: Db, ym: string, now: Date = new Date()): void {
  if (isMonthLocked(db, ym, now)) {
    throw new UserError(`${formatYm(ym)} is locked. Unlock it first to make changes.`);
  }
}

export function setMonthUnlocked(db: Db, ym: string, unlocked: boolean): void {
  if (!isYm(ym)) throw new UserError("Invalid month.");
  db.insert(months)
    .values({ ym, unlocked })
    .onConflictDoUpdate({ target: months.ym, set: { unlocked } })
    .run();
}
