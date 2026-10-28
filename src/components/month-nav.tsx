import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { nextYm, prevYm } from "@/lib/dates";
import { formatYm } from "@/lib/months";

/** ‹ October 2026 › with a jump back to the current month, and optionally "All time". */
export function MonthNav({
  month,
  currentYm,
  hrefFor,
  allTime = false,
}: {
  /** "YYYY-MM", or "all" when `allTime` is enabled. */
  month: string;
  currentYm: string;
  hrefFor: (month: string) => string;
  allTime?: boolean;
}) {
  const iconLink = buttonVariants({ variant: "ghost", size: "icon-sm" });
  if (month === "all") {
    return (
      <div className="flex items-center gap-2">
        <span className="font-medium">All time</span>
        <Link href={hrefFor(currentYm)} className={buttonVariants({ variant: "outline", size: "sm" })}>
          This month
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <Link href={hrefFor(prevYm(month))} className={iconLink} aria-label="Previous month">
        <ChevronLeft />
      </Link>
      {/* The label opens the year's month grid, which doubles as a month picker. */}
      <Link
        href={`/history?year=${month.slice(0, 4)}`}
        className="min-w-32 rounded-md px-1 text-center font-medium hover:bg-muted"
        title="Pick a month"
      >
        {formatYm(month)}
      </Link>
      <Link href={hrefFor(nextYm(month))} className={iconLink} aria-label="Next month">
        <ChevronRight />
      </Link>
      {month !== currentYm ? (
        <Link href={hrefFor(currentYm)} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Today
        </Link>
      ) : null}
      {allTime ? (
        <Link href={hrefFor("all")} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          All time
        </Link>
      ) : null}
    </div>
  );
}
