/** Shared chart chrome: legend keys and the tooltip card. Text always uses text tokens, never series colours. */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const AXIS_TICK = { fill: "var(--chart-axis)", fontSize: 12 };

/** Legend key that mirrors the mark: a swatch for bars/slices, a short stroke for lines. */
export function Key({
  color,
  shape = "rect",
  dashed,
}: {
  color: string;
  shape?: "rect" | "line";
  dashed?: boolean;
}) {
  return shape === "rect" ? (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-[3px]"
      style={{ backgroundColor: color }}
    />
  ) : (
    <span
      aria-hidden
      className={cn("inline-block w-3.5 shrink-0 border-t-2", dashed && "border-dashed")}
      style={{ borderColor: color }}
    />
  );
}

export function Legend({
  items,
}: {
  items: { label: string; color: string; shape?: "rect" | "line"; dashed?: boolean }[];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <Key color={i.color} shape={i.shape} dashed={i.dashed} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Tooltip card: a title, then rows with the value leading and the series name secondary. */
export function TooltipCard({
  title,
  rows,
}: {
  title: ReactNode;
  rows: { key: string; label: string; value: string; color?: string; dashed?: boolean }[];
}) {
  return (
    <div className="min-w-36 rounded-lg bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10">
      <p className="mb-1 text-muted-foreground">{title}</p>
      <ul className="grid gap-0.5">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-2">
            {r.color ? <Key color={r.color} shape="line" dashed={r.dashed} /> : <span className="w-3.5" />}
            <span className="font-semibold tabular-nums">{r.value}</span>
            <span className="text-muted-foreground">{r.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
