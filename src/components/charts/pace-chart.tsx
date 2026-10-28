"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Currency } from "@/db/enums";
import type { PacePoint } from "@/lib/dashboard/dashboard";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { AXIS_TICK, Legend, TooltipCard } from "./chart-parts";

const SPENT = "var(--series-expense)";
const PACE = "var(--chart-reference)";

/** Cumulative spending this month against an even budget pace (a dashed reference line). */
export function PaceChart({
  data,
  currency,
  monthLabel,
  fill = false,
}: {
  data: PacePoint[];
  currency: Currency;
  monthLabel: string;
  /** Grow to fill the card's height (when it sits next to a taller card). */
  fill?: boolean;
}) {
  const money = (v: number) => formatMoney(Math.round(v), currency, { whole: true });
  const hasBudget = data.some((d) => d.budget !== null);
  return (
    <figure className={cn("grid gap-3", fill && "flex flex-1 flex-col")}>
      <Legend
        items={[
          { label: "Spent so far", color: SPENT, shape: "line" },
          ...(hasBudget ? [{ label: "Budget pace", color: PACE, shape: "line" as const, dashed: true }] : []),
        ]}
      />
      {/* Absolutely positioned so the chart can follow a height set by the layout. */}
      <div className={cn("relative w-full", fill ? "min-h-48 flex-1" : "h-48")} aria-hidden>
        <ResponsiveContainer className="absolute inset-0">
          <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="day"
              tickLine={false}
              axisLine={{ stroke: "var(--chart-grid)" }}
              tick={AXIS_TICK}
              ticks={[1, 8, 15, 22, data.length]}
            />
            <YAxis
              width={52}
              tickLine={false}
              axisLine={false}
              tick={AXIS_TICK}
              tickFormatter={(v: number) => formatMoney(Math.round(v), currency, { compact: true })}
            />
            <Tooltip
              cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }}
              content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as PacePoint | undefined) : undefined;
                if (!p) return null;
                return (
                  <TooltipCard
                    title={`Day ${p.day}`}
                    rows={[
                      ...(p.actual !== null
                        ? [{ key: "a", label: "spent", value: money(p.actual), color: SPENT }]
                        : []),
                      ...(p.budget !== null
                        ? [
                            {
                              key: "b",
                              label: "budget pace",
                              value: money(p.budget),
                              color: PACE,
                              dashed: true,
                            },
                          ]
                        : []),
                    ]}
                  />
                );
              }}
            />
            {hasBudget ? (
              <Line
                dataKey="budget"
                stroke={PACE}
                strokeWidth={2}
                strokeDasharray="4 4"
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />
            ) : null}
            <Line
              dataKey="actual"
              stroke={SPENT}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              dot={false}
              activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Cumulative spending by day, {monthLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Spent so far</th>
            {hasBudget ? <th scope="col">Budget pace</th> : null}
          </tr>
        </thead>
        <tbody>
          {data
            .filter((d) => d.actual !== null)
            .map((d) => (
              <tr key={d.day}>
                <th scope="row">{d.day}</th>
                <td>{money(d.actual!)}</td>
                {hasBudget ? <td>{money(d.budget!)}</td> : null}
              </tr>
            ))}
        </tbody>
      </table>
    </figure>
  );
}
