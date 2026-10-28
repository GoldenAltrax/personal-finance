import Link from "next/link";
import { CategoryIcon } from "@/components/category-icon";
import type { Currency } from "@/db/enums";
import type { BudgetLine } from "@/lib/budgets/budgets";
import type { BudgetState } from "@/lib/budgets/math";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const BAR: Record<BudgetState, string> = { ok: "bg-emerald-500", warn: "bg-amber-500", over: "bg-red-500" };
export const STATE_TEXT: Record<BudgetState, string> = {
  ok: "text-emerald-500",
  warn: "text-amber-500",
  over: "text-red-500",
};

/** Horizontal progress bar; `marker` (0–1) draws today's even-spend pace. */
export function BudgetBar({
  ratio,
  state,
  marker,
}: {
  ratio: number | null;
  state: BudgetState;
  marker?: number;
}) {
  const width = ratio === null ? (state === "over" ? 1 : 0) : Math.min(ratio, 1);
  return (
    <div className="relative h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      <div className={cn("h-full rounded-full", BAR[state])} style={{ width: `${width * 100}%` }} />
      {marker !== undefined ? (
        <div className="absolute inset-y-0 w-0.5 bg-foreground/70" style={{ left: `${marker * 100}%` }} />
      ) : null}
    </div>
  );
}

export const leftOrOver = (remaining: number, currency: Currency) =>
  remaining < 0
    ? `${formatMoney(-remaining, currency, { whole: true })} over`
    : `${formatMoney(remaining, currency, { whole: true })} left`;

export function BudgetLineRow({ line, href }: { line: BudgetLine; href: string }) {
  const { currency: cur, other } = line;
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-3 py-3 transition-colors hover:bg-muted/50">
        <CategoryIcon icon={line.category.icon} color={line.category.color} />
        <div className="grid min-w-0 flex-1 gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-sm font-medium">{line.category.name}</p>
            <p className={cn("shrink-0 text-sm font-medium tabular-nums", STATE_TEXT[line.state])}>
              {leftOrOver(line.remaining, cur)}
            </p>
          </div>
          <BudgetBar ratio={line.ratio} state={line.state} />
          <div className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
            <span>
              {formatMoney(line.spent, cur, { whole: true })} of{" "}
              {formatMoney(line.budget, cur, { whole: true })}
              {line.ratio !== null ? ` · ${Math.round(line.ratio * 100)}%` : ""}
            </span>
            {other ? <span>{leftOrOver(other.remaining, other.currency)}</span> : null}
          </div>
        </div>
      </Link>
    </li>
  );
}
