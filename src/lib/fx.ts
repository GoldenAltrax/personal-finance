/**
 * USD→INR exchange rates. Stored as integers: INR per USD × 1_000_000.
 * Source: Frankfurter (ECB reference rates, no API key). Weekends/holidays
 * resolve to the previous business day's rate.
 */
import { z } from "zod";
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

const FRANKFURTER = "https://api.frankfurter.dev/v1";

const singleSchema = z.object({
  base: z.literal("USD"),
  date: z.iso.date(),
  rates: z.object({ INR: z.number().positive() }),
});

const rangeSchema = z.object({
  base: z.literal("USD"),
  rates: z.record(z.iso.date(), z.object({ INR: z.number().positive() })),
});

// JSON numbers like 95.18 are converted via their shortest decimal string, not by multiplying a float.
const toMicro = (n: number) => {
  const micro = parseRate(String(n));
  if (micro === null) throw new Error(`Unexpected rate value from FX API: ${n}`);
  return micro;
};

type Fetch = typeof fetch;

async function getJson(url: string, fetchImpl: Fetch): Promise<unknown> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!res.ok) throw new Error(`FX API ${res.status} for ${url}`);
  return res.json();
}

/** Rate for one date ("latest" for today). Returns the date the rate actually applies to. */
export async function fetchUsdInrRate(date: string | "latest", fetchImpl: Fetch = fetch): Promise<RatePoint> {
  const data = singleSchema.parse(await getJson(`${FRANKFURTER}/${date}?base=USD&symbols=INR`, fetchImpl));
  return { date: data.date, usdInrMicro: toMicro(data.rates.INR) };
}

/** All business-day rates in [start, end], sorted by date. */
export async function fetchUsdInrRange(
  start: string,
  end: string,
  fetchImpl: Fetch = fetch,
): Promise<RatePoint[]> {
  const data = rangeSchema.parse(
    await getJson(`${FRANKFURTER}/${start}..${end}?base=USD&symbols=INR`, fetchImpl),
  );
  return Object.entries(data.rates)
    .map(([date, r]) => ({ date, usdInrMicro: toMicro(r.INR) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
