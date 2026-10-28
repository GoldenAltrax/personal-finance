/**
 * When a recurring rule falls due. Pure date arithmetic on "YYYY-MM-DD" strings.
 *
 * The nth occurrence is always computed from the start date (never by stepping
 * from the previous one), so a rule on the 31st lands on Feb 28/29 in short
 * months and goes back to the 31st afterwards instead of drifting.
 */
import { addDays, addMonths, daysBetween, daysInMonth, parseYm, ymOf } from "@/lib/dates";

export const FREQUENCIES = ["weekly", "monthly", "yearly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export interface Schedule {
  frequency: Frequency;
  /** Every `interval` weeks/months/years (>= 1). */
  interval: number;
  startDate: string;
  endDate: string | null;
  /** Preferred day for monthly/yearly rules; defaults to the start date's day. */
  dayOfMonth: number | null;
}

const monthIndex = (ym: string) => {
  const { year, month } = parseYm(ym);
  return year * 12 + month - 1;
};

/** The nth occurrence (n = 0 is the start date, ignoring the end date). */
export function occurrence(s: Schedule, n: number): string {
  if (s.frequency === "weekly") return addDays(s.startDate, 7 * s.interval * n);
  const step = s.frequency === "monthly" ? s.interval : 12 * s.interval;
  const ym = addMonths(ymOf(s.startDate), step * n);
  const { year, month } = parseYm(ym);
  const day = Math.min(s.dayOfMonth ?? Number(s.startDate.slice(8, 10)), daysInMonth(year, month));
  return `${ym}-${String(day).padStart(2, "0")}`;
}

/** Index of the first occurrence on or after `date`. */
function firstIndexOnOrAfter(s: Schedule, date: string): number {
  if (date <= s.startDate) return 0;
  let n =
    s.frequency === "weekly"
      ? Math.floor(daysBetween(s.startDate, date) / (7 * s.interval))
      : Math.floor(
          (monthIndex(ymOf(date)) - monthIndex(ymOf(s.startDate))) /
            (s.frequency === "monthly" ? s.interval : 12 * s.interval),
        );
  while (occurrence(s, n) < date) n++;
  return n;
}

/** The first occurrence on or after `date`, or null once the rule has ended. */
export function nextOccurrence(s: Schedule, date: string): string | null {
  const next = occurrence(s, firstIndexOnOrAfter(s, date));
  return s.endDate && next > s.endDate ? null : next;
}

/** Every occurrence in [from, to], capped at `limit`. */
export function occurrencesBetween(s: Schedule, from: string, to: string, limit = 400): string[] {
  const out: string[] = [];
  for (let n = firstIndexOnOrAfter(s, from); out.length < limit; n++) {
    const d = occurrence(s, n);
    if (d > to || (s.endDate && d > s.endDate)) break;
    out.push(d);
  }
  return out;
}

const ORDINAL = (n: number) => {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
};
const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const utc = (d: string) => new Date(`${d}T00:00:00Z`);

/** "Every month on the 3rd", "Every 2 weeks on Tuesday", "Every year on 10 March". */
export function describeSchedule(s: Schedule): string {
  const unit = { weekly: "week", monthly: "month", yearly: "year" }[s.frequency];
  const every = s.interval === 1 ? `Every ${unit}` : `Every ${s.interval} ${unit}s`;
  if (s.frequency === "weekly") return `${every} on ${WEEKDAY.format(utc(s.startDate))}`;
  if (s.frequency === "monthly") {
    const day = s.dayOfMonth ?? Number(s.startDate.slice(8, 10));
    return `${every} on the ${day >= 29 ? `${ORDINAL(day)} (or last day)` : ORDINAL(day)}`;
  }
  return `${every} on ${DAY_MONTH.format(utc(s.startDate))}`;
}

/** Roughly how many times a year the rule runs, for monthly/yearly cost views. */
export function timesPerYear(s: Pick<Schedule, "frequency" | "interval">): number {
  return { weekly: 52 / s.interval, monthly: 12 / s.interval, yearly: 1 / s.interval }[s.frequency];
}
