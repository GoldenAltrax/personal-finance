/** Display formatting for calendar dates (ISO strings, no time zone shifts). */
import { daysBetween } from "./dates";

const toUtc = (iso: string) =>
  new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "2026-10-27" → "27 Oct 2026". */
export const formatDate = (iso: string) => DATE.format(toUtc(iso));

/** "2026-10-27" → "Tue 27 Oct", for list headings. */
export const formatDay = (iso: string) => DAY.format(toUtc(iso)).replace(",", "");

/** 0.237 → "24%". */
export const formatPercent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/** When something is due, relative to today: "Today", "Tomorrow", "Thu 5 Nov", "10 Mar 2027", "Overdue · Tue 6 Oct". */
export function formatDue(date: string, today: string): string {
  const days = daysBetween(today, date);
  if (days < 0) return `Overdue · ${formatDay(date)}`;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return date.slice(0, 4) === today.slice(0, 4) ? formatDay(date) : formatDate(date);
}
