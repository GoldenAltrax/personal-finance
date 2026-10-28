import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

/** "↑ 12% vs Sep", coloured by whether that direction is good. Never colour alone: arrow + words. */
export function Delta({
  current,
  previous,
  prevLabel,
  upIsGood,
}: {
  current: number;
  previous: number;
  prevLabel: string;
  upIsGood: boolean;
}) {
  if (previous <= 0 || current === previous) return null;
  const change = (current - previous) / previous;
  const up = change > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p
      className={cn(
        "flex items-center gap-0.5 text-xs",
        up === upIsGood ? "text-emerald-500" : "text-red-500",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      <span>
        {up ? "up" : "down"} {formatPercent(Math.abs(change))} vs {prevLabel}
      </span>
    </p>
  );
}

export function Kpi({
  label,
  value,
  sub,
  extra,
  tone,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  extra?: ReactNode;
  tone?: string;
}) {
  return (
    <div className="grid min-w-0 content-start gap-0.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-semibold [overflow-wrap:anywhere] sm:text-2xl", tone)}>{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
      {extra}
    </div>
  );
}
