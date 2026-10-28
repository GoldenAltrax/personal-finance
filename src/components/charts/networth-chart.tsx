"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Currency } from "@/db/enums";
import { formatMoney } from "@/lib/money";
import { AXIS_TICK, TooltipCard } from "./chart-parts";

export interface WorthPoint {
  label: string;
  title: string;
  net: number;
  assets: number;
  liabilities: number;
}

const NET = "var(--series-income)";

/** Net worth over time: one series, a line with a light wash, on a single money axis. */
export function NetWorthChart({ data, currency }: { data: WorthPoint[]; currency: Currency }) {
  const money = (v: number) => formatMoney(Math.round(v), currency, { whole: true });
  const hasNegative = data.some((d) => d.net < 0);
  return (
    <figure className="grid gap-3">
      <div className="h-56 w-full" aria-hidden>
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: "var(--chart-grid)" }}
              tick={AXIS_TICK}
              interval="preserveStartEnd"
              minTickGap={16}
            />
            <YAxis
              width={56}
              tickLine={false}
              axisLine={false}
              tick={AXIS_TICK}
              tickFormatter={(v: number) => formatMoney(Math.round(v), currency, { compact: true })}
            />
            {hasNegative ? <ReferenceLine y={0} stroke="var(--chart-axis)" /> : null}
            <Tooltip
              cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }}
              content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as WorthPoint | undefined) : undefined;
                if (!p) return null;
                return (
                  <TooltipCard
                    title={p.title}
                    rows={[
                      { key: "n", label: "net worth", value: money(p.net), color: NET },
                      { key: "a", label: "assets", value: money(p.assets) },
                      { key: "l", label: "owed", value: money(p.liabilities) },
                    ]}
                  />
                );
              }}
            />
            <Area
              dataKey="net"
              type="monotone"
              stroke={NET}
              strokeWidth={2}
              fill={NET}
              fillOpacity={0.1}
              activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Net worth by month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Net worth</th>
            <th scope="col">Assets</th>
            <th scope="col">Owed</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.title}>
              <th scope="row">{d.title}</th>
              <td>{money(d.net)}</td>
              <td>{money(d.assets)}</td>
              <td>{money(d.liabilities)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
