/**
 * USD→INR exchange rates. Stored as integers: INR per USD × 1_000_000.
 * Weekends/holidays resolve to the previous business day's rate.
 * Safe to import in the browser; fetching rates lives in fx-api.ts.
 */
import { RATE_SCALE } from "./money";

const RATE_RE = /^(\d{1,6})(?:\.(\d{1,6}))?$/;

/** "95.18" → 95_180_000. Returns null for malformed or non-positive input. */
export function parseRate(input: string): number | null {
  const match = RATE_RE.exec(input.trim());
  if (!match) return null;
  const [, whole, frac = ""] = match;
  const micro = Number(whole) * RATE_SCALE + Number(frac.padEnd(6, "0"));
  return micro > 0 ? micro : null;
}

/** 95_180_000 → "95.18" (trailing zeros trimmed, at least 2 decimals). */
export function formatRate(micro: number): string {
  const whole = Math.trunc(micro / RATE_SCALE);
  const frac = String(micro % RATE_SCALE)
    .padStart(6, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return `${whole}.${frac}`;
}

export interface RatePoint {
  date: string; // YYYY-MM-DD
  usdInrMicro: number;
}

/**
 * Rate in effect on `date`: the latest point on or before it, else the earliest
 * known point (for dates before our history starts). `points` must be sorted by date.
 */
export function rateForDate(points: readonly RatePoint[], date: string): number | null {
  if (points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].date <= date) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return points[found === -1 ? 0 : found].usdInrMicro;
}
