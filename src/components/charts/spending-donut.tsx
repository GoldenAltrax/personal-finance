"use client";

import Link from "next/link";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { Currency } from "@/db/enums";
import { formatMoney } from "@/lib/money";
import { Key, TooltipCard } from "./chart-parts";

export interface DonutSlice {
  key: string;
  label: string;
  /** The category's own colour, so it matches its icon everywhere else. */
  color: string;
  value: number;
  share: number;
  href?: string;
}

const pct = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Part-to-whole for the month's spending (at most six slices). The legend beside it
 * names every slice with its amount, so nothing depends on telling colours apart.
 */
export function SpendingDonut({
  slices,
  total,
  currency,
}: {
  slices: DonutSlice[];
  total: number;
  currency: Currency;
}) {
  const money = (v: number) => formatMoney(v, currency, { whole: true });
  // Side by side only when the card itself is wide enough; stacked otherwise.
  return (
    <div className="@container">
      <figure className="grid items-center gap-4 @md:grid-cols-[10rem_1fr]">
        <div className="relative mx-auto size-40" aria-hidden>
          <ResponsiveContainer>
            <PieChart>
              <Pie
                data={slices}
                dataKey="value"
                nameKey="label"
                innerRadius="64%"
                outerRadius="100%"
                startAngle={90}
                endAngle={-270}
                stroke="var(--card)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {slices.map((s) => (
                  <Cell key={s.key} fill={s.color} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  const s = active ? (payload?.[0]?.payload as DonutSlice | undefined) : undefined;
                  if (!s) return null;
                  return (
                    <TooltipCard
                      title={s.label}
                      rows={[{ key: "v", label: pct(s.share), value: money(s.value), color: s.color }]}
                    />
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xs text-muted-foreground">Spent</span>
            <span className="text-base font-semibold">{formatMoney(total, currency, { compact: true })}</span>
          </div>
        </div>
        <ul className="grid min-w-0 gap-1.5 text-sm">
          {slices.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <Key color={s.color} />
              {s.href ? (
                <Link href={s.href} className="min-w-0 flex-1 truncate hover:underline">
                  {s.label}
                </Link>
              ) : (
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
              )}
              <span className="tabular-nums">{money(s.value)}</span>
              <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">
                {pct(s.share)}
              </span>
            </li>
          ))}
        </ul>
      </figure>
    </div>
  );
}
