/** Pieces of the year summary page: comparison labels and the per-category table. */
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import type { Currency } from "@/db/enums";
import { formatPercent } from "@/lib/format";
import type { CategoryYear } from "@/lib/history/history";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const SHORT = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
export const LONG = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });
export const monthDate = (year: number, month: number) => new Date(Date.UTC(year, month - 1, 1));
export const shortMonth = (ym: string) => SHORT.format(new Date(`${ym}-01T00:00:00Z`));

/** What the year is compared with: "2025" for a full year, "Jan–Oct 2025" for the year so far. */
export function comparisonLabel(year: number, covered: number) {
  if (covered === 12) return String(year - 1);
  const last = SHORT.format(monthDate(year - 1, covered));
  return covered === 1 ? `${last} ${year - 1}` : `Jan–${last} ${year - 1}`;
}

/** Change against last year, with an arrow and words so it never relies on colour. */
function YearChange({
  now,
  before,
  cur,
  upIsGood,
}: {
  now: number;
  before: number;
  cur: Currency;
  upIsGood: boolean;
}) {
  const diff = now - before;
  if (diff === 0) return <span className="text-muted-foreground">same</span>;
  if (before === 0) return <span className="text-muted-foreground">new</span>;
  const up = diff > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5",
        up === upIsGood ? "text-emerald-500" : "text-red-500",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {formatMoney(Math.abs(diff), cur, { whole: true })}
      <span className="sr-only">{up ? " more" : " less"}</span>
    </span>
  );
}

export function CategoryBars({
  items,
  cur,
  total,
  covered,
  hasPrevious,
  upIsGood,
  prevLabel,
}: {
  items: CategoryYear[];
  cur: Currency;
  total: number;
  covered: number;
  hasPrevious: boolean;
  upIsGood: boolean;
  prevLabel: string;
}) {
  return (
    <table className="w-full text-sm">
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th scope="col" className="pb-2 text-left font-normal">
            Category
          </th>
          <th scope="col" className="pb-2 text-right font-normal">
            Total
          </th>
          <th scope="col" className="hidden pb-2 text-right font-normal sm:table-cell">
            Per month
          </th>
          {hasPrevious ? (
            <th scope="col" className="pb-2 pl-3 text-right font-normal">
              vs {prevLabel}
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {items.map((c) => {
          const share = total > 0 ? c.total[cur] / total : 0;
          return (
            <tr key={c.category.id}>
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CategoryIcon icon={c.category.icon} color={c.category.color} className="size-7" />
                  <div className="grid min-w-0 flex-1 gap-1">
                    <span className="truncate">{c.category.name}</span>
                    <div className="h-1.5 rounded-full bg-muted" aria-hidden>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${share * 100}%`, backgroundColor: c.category.color }}
                      />
                    </div>
                  </div>
                </div>
              </th>
              <td className="py-2 text-right tabular-nums">
                {formatMoney(c.total[cur], cur, { whole: true })}
                <span className="block text-xs text-muted-foreground">{formatPercent(share)}</span>
              </td>
              <td className="hidden py-2 text-right text-muted-foreground tabular-nums sm:table-cell">
                {covered ? formatMoney(Math.round(c.total[cur] / covered), cur, { whole: true }) : "—"}
              </td>
              {hasPrevious ? (
                <td className="py-2 pl-3 text-right text-xs tabular-nums">
                  <YearChange now={c.total[cur]} before={c.previous[cur]} cur={cur} upIsGood={upIsGood} />
                </td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
