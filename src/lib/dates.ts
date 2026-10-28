/**
 * Calendar helpers on plain strings ("YYYY-MM-DD" dates, "YYYY-MM" months).
 * No time zones involved: a transaction's date is the calendar day you entered.
 */

const YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isYm(s: string): boolean {
  return YM_RE.test(s);
}

export function isIsoDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  return Number(m[3]) <= daysInMonth(Number(m[1]), Number(m[2]));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function makeYm(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

export function parseYm(ym: string): { year: number; month: number } {
  const m = YM_RE.exec(ym);
  if (!m) throw new RangeError(`Invalid month: ${ym}`);
  return { year: Number(m[1]), month: Number(m[2]) };
}

export function ymOf(date: string): string {
  return date.slice(0, 7);
}

export function addMonths(ym: string, n: number): string {
  const { year, month } = parseYm(ym);
  const idx = year * 12 + (month - 1) + n;
  return makeYm(Math.floor(idx / 12), (idx % 12) + 1);
}

export const prevYm = (ym: string) => addMonths(ym, -1);
export const nextYm = (ym: string) => addMonths(ym, 1);

/** Inclusive list of months from `from` to `to`. */
export function ymRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let ym = from; ym <= to; ym = nextYm(ym)) out.push(ym);
  return out;
}

/** First and last calendar date of a month, for `date BETWEEN ? AND ?` queries. */
export function monthBounds(ym: string): { start: string; end: string } {
  const { year, month } = parseYm(ym);
  return { start: `${ym}-01`, end: `${ym}-${pad2(daysInMonth(year, month))}` };
}

/** Today's date in the server's local time zone (or TZ env), as YYYY-MM-DD. */
export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Past months are read-only unless explicitly unlocked; current and future months are editable. */
export function isMonthEditable(ym: string, currentYm: string, unlocked: boolean): boolean {
  return ym >= currentYm || unlocked;
}

function dateToUtc(date: string): number {
  if (!isIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
}

export function addDays(date: string, n: number): string {
  const d = new Date(dateToUtc(date) + n * 86_400_000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Whole days from `a` to `b` (negative when b is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round((dateToUtc(b) - dateToUtc(a)) / 86_400_000);
}
