"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Currency } from "@/db/enums";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { AXIS_TICK, Legend, TooltipCard } from "./chart-parts";

export interface TrendPoint {
  /** Short month label, e.g. "Oct". */
  label: string;
  /** Full label for tooltips and the table, e.g. "October 2026". */
  title: string;
  income: number;
  expense: number;
}

const INCOME = "var(--series-income)";
const EXPENSE = "var(--series-expense)";

/** Income vs spending per month: grouped columns on one money axis. */
export function TrendChart({
  data,
  currency,
  fill = false,
}: {
  data: TrendPoint[];
  currency: Currency;
  /** Grow to fill the card's height (when it sits next to a taller card). */
  fill?: boolean;
}) {
  const money = (v: number) => formatMoney(Math.round(v), currency, { whole: true });
  return (
    <figure className={cn("grid gap-3", fill && "flex flex-1 flex-col")}>
      <Legend
        items={[
          { label: "Income", color: INCOME },
          { label: "Spent", color: EXPENSE },
        ]}
      />
      {/* Absolutely positioned so the chart can follow a height set by the layout. */}
      <div className={cn("relative w-full", fill ? "min-h-56 flex-1" : "h-56")} aria-hidden>
        <ResponsiveContainer className="absolute inset-0">
          <BarChart
            data={data}
            barGap={2}
            barCategoryGap="22%"
            margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: "var(--chart-grid)" }}
              tick={AXIS_TICK}
            />
            <YAxis
              width={52}
              tickLine={false}
              axisLine={false}
              tick={AXIS_TICK}
              tickFormatter={(v: number) => formatMoney(Math.round(v), currency, { compact: true })}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.5 }}
              content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as TrendPoint | undefined) : undefined;
                if (!p) return null;
                return (
                  <TooltipCard
                    title={p.title}
                    rows={[
                      { key: "i", label: "income", value: money(p.income), color: INCOME },
                      { key: "e", label: "spent", value: money(p.expense), color: EXPENSE },
                      {
                        key: "n",
                        label: "net",
                        value: formatMoney(Math.round(p.income - p.expense), currency, {
                          whole: true,
                          signed: true,
                        }),
                      },
                    ]}
                  />
                );
              }}
            />
            <Bar
              dataKey="income"
              fill={INCOME}
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
            <Bar
              dataKey="expense"
              fill={EXPENSE}
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Income and spending per month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Income</th>
            <th scope="col">Spent</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.title}>
              <th scope="row">{d.title}</th>
              <td>{money(d.income)}</td>
              <td>{money(d.expense)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
