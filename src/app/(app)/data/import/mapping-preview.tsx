"use client";

import { formatDate } from "@/lib/format";
import { readRow, type Mapping } from "@/lib/import/mapping";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** How the first few rows read with the current mapping, or why the mapping isn't usable yet. */
export function MappingPreview({
  rows,
  mapping,
  problem,
}: {
  rows: string[][];
  mapping: Mapping | null;
  problem?: string;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full min-w-[32rem] text-sm">
        <caption className="mb-2 text-left text-xs text-muted-foreground">
          How the first rows will read
        </caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="pb-1 text-left font-normal">Date</th>
            <th className="pb-1 text-left font-normal">Description</th>
            <th className="pb-1 text-right font-normal">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {mapping ? (
            rows.slice(0, 5).map((row, i) => {
              const r = readRow(row, mapping);
              return "error" in r ? (
                <tr key={i}>
                  <td colSpan={3} className="py-1.5 text-red-500">
                    {r.error}
                  </td>
                </tr>
              ) : (
                <tr key={i}>
                  <td className="py-1.5 whitespace-nowrap">{formatDate(r.values.date)}</td>
                  <td className="max-w-64 truncate py-1.5">{r.values.note}</td>
                  <td
                    className={cn(
                      "py-1.5 text-right tabular-nums",
                      r.values.kind === "income" && "text-emerald-500",
                    )}
                  >
                    {r.values.kind === "income" ? "+" : "−"}
                    {formatMoney(r.values.amount, r.values.currency)}
                  </td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td colSpan={3} className="py-1.5 text-muted-foreground">
                {problem}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
