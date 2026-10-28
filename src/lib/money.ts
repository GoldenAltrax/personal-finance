/**
 * Money helpers. Amounts are integer minor units (paise / cents) everywhere;
 * floats never touch stored values. Conversion uses BigInt so large amounts
 * times rates can't lose precision.
 */
import type { Currency } from "@/db/enums";

export type { Currency };

export const MINOR_PER_MAJOR = 100;
/** ₹10,000 crore / $100bn: generous ceiling that keeps every amount a safe integer. */
export const MAX_AMOUNT_MINOR = 10_000_000_000_000;

export const RATE_SCALE = 1_000_000;

const LOCALES: Record<Currency, string> = { INR: "en-IN", USD: "en-US" };

export const otherCurrency = (c: Currency): Currency => (c === "INR" ? "USD" : "INR");

const AMOUNT_RE = /^(\d+)(?:\.(\d{0,2}))?$/;

/**
 * Parse user input like "1,23,456.7", "₹ 99", "$1,000.05" into minor units.
 * Returns null for anything that isn't a non-negative amount with at most two decimals.
 */
export function parseAmount(input: string): number | null {
  const cleaned = input
    .trim()
    .replace(/^[₹$]\s*/, "")
    .replace(/[,\s_]/g, "");
  const match = AMOUNT_RE.exec(cleaned);
  if (!match) return null;
  const [, whole, frac = ""] = match;
  if (whole.length > 15) return null;
  const minor = Number(whole) * MINOR_PER_MAJOR + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) return null;
  return minor;
}

/** Exact decimal string for minor units, e.g. -12345 → "-123.45". */
export function minorToDecimalString(minor: number): string {
  assertInteger(minor);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const whole = Math.trunc(abs / MINOR_PER_MAJOR);
  const frac = String(abs % MINOR_PER_MAJOR).padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}

const formatterCache = new Map<string, Intl.NumberFormat>();

export interface FormatOptions {
  /** Drop the decimals (rounded half away from zero). Handy for dashboard tiles. */
  whole?: boolean;
  /** Compact notation, e.g. ₹1.2L / $12K. */
  compact?: boolean;
  /** Always show a + or − sign. */
  signed?: boolean;
}

export function formatMoney(minor: number, currency: Currency, opts: FormatOptions = {}): string {
  const key = `${currency}|${opts.whole ? 1 : 0}|${opts.compact ? 1 : 0}|${opts.signed ? 1 : 0}`;
  let fmt = formatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(LOCALES[currency], {
      style: "currency",
      currency,
      notation: opts.compact ? "compact" : "standard",
      minimumFractionDigits: opts.whole || opts.compact ? 0 : 2,
      maximumFractionDigits: opts.whole ? 0 : opts.compact ? 1 : 2,
      signDisplay: opts.signed ? "exceptZero" : "auto",
      roundingMode: "halfExpand",
    });
    formatterCache.set(key, fmt);
  }
  // Intl accepts decimal strings, so formatting is exact for any safe integer.
  return fmt.format(minorToDecimalString(minor) as unknown as number);
}

/** Integer division rounding half away from zero. */
function divRound(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n % d;
  if (r === 0n) return q;
  const twice = (r < 0n ? -r : r) * 2n;
  if (twice < d) return q;
  return n < 0n ? q - 1n : q + 1n;
}

/**
 * Convert minor units between INR and USD.
 * @param usdInrMicro INR per 1 USD × 1_000_000 (e.g. 95.18 → 95_180_000)
 */
export function convert(minor: number, from: Currency, to: Currency, usdInrMicro: number): number {
  assertInteger(minor);
  if (from === to) return minor;
  if (!Number.isSafeInteger(usdInrMicro) || usdInrMicro <= 0) {
    throw new RangeError(`Invalid FX rate: ${usdInrMicro}`);
  }
  const amount = BigInt(minor);
  const rate = BigInt(usdInrMicro);
  const scale = BigInt(RATE_SCALE);
  const result = from === "USD" ? divRound(amount * rate, scale) : divRound(amount * scale, rate);
  return Number(result);
}

/** Express an amount in both currencies, original first. */
export function dualAmount(minor: number, currency: Currency, usdInrMicro: number) {
  return {
    INR: convert(minor, currency, "INR", usdInrMicro),
    USD: convert(minor, currency, "USD", usdInrMicro),
  } satisfies Record<Currency, number>;
}

export function sumMinor(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) {
    assertInteger(v);
    total += v;
  }
  if (!Number.isSafeInteger(total)) throw new RangeError("Sum overflowed safe integer range");
  return total;
}

function assertInteger(n: number) {
  if (!Number.isSafeInteger(n)) throw new TypeError(`Money must be a safe integer of minor units, got ${n}`);
}
