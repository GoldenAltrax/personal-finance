/**
 * How a CSV's columns map to transactions, plus the forgiving date and amount
 * parsing bank exports need. No database access, so the mapping screen can use
 * it for a live preview; the server re-validates everything on import.
 */
import { z } from "zod";
import { CURRENCIES, type Currency } from "@/db/enums";
import { DELIMITERS } from "@/lib/csv/csv";
import { isIsoDate } from "@/lib/dates";

export const DATE_ORDERS = ["YMD", "DMY", "MDY"] as const;
export type DateOrder = (typeof DATE_ORDERS)[number];
export const DATE_ORDER_LABELS: Record<DateOrder, string> = {
  YMD: "2026-10-27 (year first)",
  DMY: "27/10/2026 (day first)",
  MDY: "10/27/2026 (month first)",
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * "27/10/2026", "27-Oct-2026", "27 October 2026", "2026-10-27T10:00:00" → "2026-10-27".
 * Two-digit years are 2000s. Returns null when it isn't a real date in that order.
 */
export function parseDate(raw: string, order: DateOrder): string | null {
  const s = raw.trim().replace(/[T ]\d{1,2}:\d{2}(:\d{2})?.*$/, "");
  const parts = s.split(/[-/.\s,]+/).filter(Boolean);
  if (parts.length !== 3) return null;
  const named = parts.findIndex((p) => /^[a-z]{3,}/i.test(p));
  let year: string, month: string, day: string;
  if (named !== -1) {
    // A month name settles the ambiguity: the other two are day and year.
    const m = MONTHS.indexOf(parts[named].slice(0, 3).toLowerCase());
    if (m === -1) return null;
    const rest = parts.filter((_, i) => i !== named);
    const yearFirst = rest[0].length === 4;
    [year, day] = yearFirst ? [rest[0], rest[1]] : [rest[1], rest[0]];
    month = String(m + 1);
  } else if (order === "YMD") [year, month, day] = parts;
  else if (order === "DMY") [day, month, year] = parts;
  else [month, day, year] = parts;
  if (!/^\d{2}(\d{2})?$/.test(year) || !/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day)) return null;
  const iso = `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

/**
 * A bank-style amount to signed minor units: "1,234.50", "-1234.5", "(1,234.50)",
 * "₹ 1,234", "$12", "1,234.00 Dr" (debit, negative), "500 CR", "1.234,50".
 * Returns null when unreadable.
 */
export function parseSignedAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  const drcr = /\s*\b(dr|cr)\.?$/i.exec(s) ?? /^(dr|cr)\.?\s*/i.exec(s);
  if (drcr) {
    negative = drcr[1].toLowerCase() === "dr";
    s = s.replace(drcr[0], "");
  }
  if (/^\(.*\)$/.test(s)) {
    negative = !negative;
    s = s.slice(1, -1);
  }
  s = s
    .replace(/^(rs\.?|inr|usd)\s*/i, "")
    .replace(/\s*(inr|usd)$/i, "")
    .replace(/[₹$\s]/g, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  } else if (s.startsWith("+")) s = s.slice(1);
  // European style "1.234,50" or "12,5".
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s) || /^\d+,\d{1,2}$/.test(s))
    s = s.replace(/\./g, "").replace(",", ".");
  s = s.replace(/,/g, "");
  const m = /^(\d+)(?:\.(\d{1,2})\d*)?$/.exec(s);
  if (!m) return null;
  // Extra decimals beyond two (rare in exports) are cut, not rounded, so nothing is invented.
  const minor = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(minor)) return null;
  return negative ? -minor : minor;
}

const column = z.number().int().min(0).max(200).nullable();

export const mappingSchema = z
  .object({
    delimiter: z.enum(DELIMITERS),
    hasHeader: z.boolean(),
    date: z.number("Choose the date column.").int().min(0).max(200),
    dateOrder: z.enum(DATE_ORDERS),
    amountMode: z.enum(["signed", "split"]),
    amount: column,
    debit: column,
    credit: column,
    /** In a single signed column: what a negative amount means. */
    negativeMeans: z.enum(["expense", "income"]),
    description: column,
    category: column,
    method: column,
    tags: column,
    currencyColumn: column,
    currency: z.enum(CURRENCIES),
    defaultExpenseCategoryId: z
      .number("Choose a category for spending.")
      .int()
      .positive("Choose a category for spending."),
    defaultIncomeCategoryId: z
      .number("Choose a category for income.")
      .int()
      .positive("Choose a category for income."),
    defaultMethodId: z.number().int().positive().nullable(),
  })
  .superRefine((m, ctx) => {
    if (m.amountMode === "signed" && m.amount === null) {
      ctx.addIssue({ code: "custom", message: "Choose the amount column." });
    }
    if (m.amountMode === "split" && m.debit === null && m.credit === null) {
      ctx.addIssue({ code: "custom", message: "Choose the money out and/or money in columns." });
    }
  });

export type Mapping = z.output<typeof mappingSchema>;

export interface RowValues {
  date: string;
  kind: "income" | "expense";
  /** Positive minor units. */
  amount: number;
  currency: Currency;
  note: string | null;
  categoryText: string | null;
  methodText: string | null;
  tags: string[];
}

const cell = (row: readonly string[], i: number | null) => (i === null ? "" : (row[i] ?? "").trim());

/** Read one CSV row with a mapping. Returns the values or the reason it can't be used. */
export function readRow(row: readonly string[], m: Mapping): { values: RowValues } | { error: string } {
  const rawDate = cell(row, m.date);
  const date = parseDate(rawDate, m.dateOrder);
  if (!date) return { error: rawDate ? `Can't read the date "${rawDate}".` : "No date." };

  let signed: number | null;
  if (m.amountMode === "signed") {
    const raw = cell(row, m.amount);
    signed = parseSignedAmount(raw);
    if (signed === null) return { error: raw ? `Can't read the amount "${raw}".` : "No amount." };
    if (m.negativeMeans === "income") signed = -signed;
  } else {
    const out = cell(row, m.debit);
    const inn = cell(row, m.credit);
    const debit = out ? parseSignedAmount(out) : 0;
    const credit = inn ? parseSignedAmount(inn) : 0;
    if (debit === null) return { error: `Can't read the amount "${out}".` };
    if (credit === null) return { error: `Can't read the amount "${inn}".` };
    signed = Math.abs(credit) - Math.abs(debit);
  }
  if (!signed) return { error: "The amount is zero." };

  const currencyText = cell(row, m.currencyColumn).toUpperCase();
  const currency: Currency =
    currencyText === "USD" || currencyText === "$"
      ? "USD"
      : currencyText === "INR" || currencyText === "₹"
        ? "INR"
        : m.currency;
  const note = cell(row, m.description).replace(/\s+/g, " ");

  return {
    values: {
      date,
      kind: signed < 0 ? "expense" : "income",
      amount: Math.abs(signed),
      currency,
      note: note ? note.slice(0, 200) : null,
      categoryText: cell(row, m.category) || null,
      methodText: cell(row, m.method) || null,
      tags: cell(row, m.tags)
        .split(/[,;|]/)
        .map((t) => t.trim().replace(/\s+/g, " "))
        .filter((t) => t && t.length <= 30)
        .slice(0, 10),
    },
  };
}

/** Columns a mapping can point at, with the header patterns that suggest them. */
const GUESSES: [keyof Mapping, RegExp][] = [
  ["date", /^(txn |transaction |value |posting |booking )?date/i],
  ["description", /narration|description|details|particulars|remarks|merchant|payee|memo|note/i],
  ["debit", /withdraw|debit|money out|paid out|^dr\b/i],
  ["credit", /deposit|credit|money in|paid in|^cr\b/i],
  ["amount", /^(transaction )?(amount|amt)\b|^value$/i],
  ["category", /categor/i],
  ["method", /payment method|^mode|^method/i],
  ["tags", /^tags?$/i],
  ["currencyColumn", /^currency$|^ccy$/i],
];

/** Best guess at a mapping from the header row and a few data rows. */
export function guessMapping(
  header: readonly string[],
  sample: readonly (readonly string[])[],
): Partial<Mapping> {
  const found: Partial<Record<keyof Mapping, number>> = {};
  header.forEach((h, i) => {
    for (const [key, re] of GUESSES) {
      if (found[key] === undefined && re.test(h.trim())) {
        found[key] = i;
        break;
      }
    }
  });
  const split = found.debit !== undefined || found.credit !== undefined;

  // Date order: a first part over 12 means day-first, a second part over 12 means month-first.
  let dateOrder: DateOrder = "DMY";
  const dates = sample.map((r) => (r[found.date ?? 0] ?? "").trim()).filter(Boolean);
  if (dates.some((d) => /^\d{4}/.test(d))) dateOrder = "YMD";
  else if (dates.some((d) => Number(d.split(/[-/.\s]/)[1]) > 12)) dateOrder = "MDY";

  return {
    date: found.date ?? 0,
    dateOrder,
    amountMode: split ? "split" : "signed",
    amount: split ? null : (found.amount ?? null),
    debit: split ? (found.debit ?? null) : null,
    credit: split ? (found.credit ?? null) : null,
    description: found.description ?? null,
    category: found.category ?? null,
    method: found.method ?? null,
    tags: found.tags ?? null,
    currencyColumn: found.currencyColumn ?? null,
  };
}
