"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/format";
import type { PlannedRow, RowStatus } from "@/lib/import/import";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PlanSummary } from "../actions";
import { Field, STATUS } from "./parts";

/** Step 3: what the check found, and the import button. */
export function ReviewStep({
  plan,
  includePossible,
  onIncludePossibleChange,
  saveAs,
  onSaveAsChange,
  pending,
  onImport,
}: {
  plan: PlanSummary;
  includePossible: boolean;
  onIncludePossibleChange: (value: boolean) => void;
  saveAs: string;
  onSaveAsChange: (value: string) => void;
  pending: boolean;
  onImport: () => void;
}) {
  const toImport = plan.counts.ready + (includePossible ? plan.counts["possible-duplicate"] : 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle>3. Review and import</CardTitle>
        <CardDescription className="flex flex-wrap gap-1.5 pt-1">
          {(Object.keys(STATUS) as RowStatus[]).map((s) =>
            plan.counts[s] ? (
              <Badge key={s} variant="outline" className={STATUS[s].className}>
                {plan.counts[s]} {STATUS[s].label.toLowerCase()}
              </Badge>
            ) : null,
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul className="grid gap-1 text-sm text-muted-foreground">
          {plan.counts.guessedCategory ? (
            <li>
              {plan.counts.guessedCategory} row{plan.counts.guessedCategory === 1 ? "" : "s"} will use the
              default category. You can recategorise them later.
            </li>
          ) : null}
          {plan.counts.locked ? (
            <li>
              {plan.counts.locked} row{plan.counts.locked === 1 ? " is" : "s are"} in locked past months.
              Imports can add to them.
            </li>
          ) : null}
        </ul>
        <div className="-mx-4 max-h-96 overflow-auto px-4">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr>
                <th className="pb-1 text-left font-normal">Line</th>
                <th className="pb-1 text-left font-normal">Status</th>
                <th className="pb-1 text-left font-normal">Date</th>
                <th className="pb-1 text-left font-normal">Description</th>
                <th className="pb-1 text-left font-normal">Category</th>
                <th className="pb-1 text-right font-normal">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {plan.rows.map((r: PlannedRow) => (
                <tr key={r.line}>
                  <td className="py-1.5 text-muted-foreground tabular-nums">{r.line}</td>
                  <td className="py-1.5">
                    <Badge variant="outline" className={STATUS[r.status].className} title={r.reason}>
                      {STATUS[r.status].label}
                    </Badge>
                  </td>
                  {r.values ? (
                    <>
                      <td className="py-1.5 whitespace-nowrap">{formatDate(r.values.date)}</td>
                      <td className="max-w-56 truncate py-1.5">{r.values.note}</td>
                      <td className={cn("py-1.5", r.values.categoryGuessed && "text-muted-foreground")}>
                        {r.values.categoryName}
                      </td>
                      <td
                        className={cn(
                          "py-1.5 text-right tabular-nums",
                          r.values.kind === "income" && "text-emerald-500",
                        )}
                      >
                        {r.values.kind === "income" ? "+" : "−"}
                        {formatMoney(r.values.amount, r.values.currency)}
                      </td>
                    </>
                  ) : (
                    <td colSpan={4} className="py-1.5 text-red-500">
                      {r.reason}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {plan.rows.length < plan.counts.total ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Showing problems and a sample of the {plan.counts.total} rows.
            </p>
          ) : null}
        </div>

        {plan.counts["possible-duplicate"] ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={includePossible}
              onChange={(e) => onIncludePossibleChange(e.target.checked)}
              className="mt-0.5 size-4 accent-primary"
            />
            Also import the {plan.counts["possible-duplicate"]} possible duplicate
            {plan.counts["possible-duplicate"] === 1 ? "" : "s"} (same date, type and amount as one you
            entered)
          </label>
        ) : null}
        <Field label="Save this mapping as (optional)" htmlFor="save-as">
          <Input
            id="save-as"
            maxLength={60}
            placeholder="e.g. HDFC savings"
            value={saveAs}
            onChange={(e) => onSaveAsChange(e.target.value)}
            className="w-64"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={onImport} disabled={pending || toImport === 0}>
            Import {toImport} transaction{toImport === 1 ? "" : "s"}
          </Button>
          <Link href="/data" className={buttonVariants({ variant: "ghost" })}>
            <ArrowLeft /> Cancel
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
