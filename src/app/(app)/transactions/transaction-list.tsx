"use client";

import { useState } from "react";
import { Repeat } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { ymOf } from "@/lib/dates";
import { formatDay } from "@/lib/format";
import { convert, formatMoney, otherCurrency, sumMinor } from "@/lib/money";
import type { TransactionRow } from "@/lib/transactions/list";
import { cn } from "@/lib/utils";
import { TransactionDialog } from "./transaction-dialog";
import type { EntryDefaults, TxnOptions } from "./types";

function groupByDate(rows: TransactionRow[]) {
  const groups: { date: string; rows: TransactionRow[] }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.date === row.date) last.rows.push(row);
    else groups.push({ date: row.date, rows: [row] });
  }
  return groups;
}

export function TransactionList({
  rows,
  lockedMonths,
  options,
  defaults,
}: {
  rows: TransactionRow[];
  lockedMonths: string[];
  options: TxnOptions;
  defaults: EntryDefaults;
}) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  // Read the row fresh on every render, so the dialog reflects revalidated data (e.g. after unlocking).
  const editing = rows.find((r) => r.id === editingId) ?? null;
  const base = options.baseCurrency;

  return (
    <>
      <div className="grid gap-4">
        {groupByDate(rows).map(({ date, rows }) => {
          const spent = sumMinor(
            rows
              .filter((r) => r.kind === "expense")
              .map((r) => convert(r.amountMinor, r.currency, base, r.fxRateMicro)),
          );
          return (
            <section key={date} aria-label={formatDay(date)}>
              <h2 className="mb-1 flex items-baseline justify-between px-1 text-xs font-medium text-muted-foreground">
                <span>{formatDay(date)}</span>
                {spent ? <span className="tabular-nums">{formatMoney(spent, base)} spent</span> : null}
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(r.id);
                        setOpen(true);
                      }}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                    >
                      <CategoryIcon icon={r.category.icon} color={r.category.color} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{r.note ?? r.category.name}</p>
                        <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                          {r.fromRecurring ? (
                            <Repeat className="size-3 shrink-0" aria-label="Recurring" />
                          ) : null}
                          <span className="truncate">
                            {[
                              r.note ? r.category.name : null,
                              r.paymentMethod?.name,
                              ...r.tags.map((x) => `#${x.name}`),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p className={cn("text-sm font-medium", r.kind === "income" && "text-emerald-500")}>
                          {r.kind === "income" ? "+" : ""}
                          {formatMoney(r.amountMinor, r.currency)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          ≈{" "}
                          {formatMoney(
                            convert(r.amountMinor, r.currency, otherCurrency(r.currency), r.fxRateMicro),
                            otherCurrency(r.currency),
                          )}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <TransactionDialog
        open={open && editing !== null}
        onOpenChange={setOpen}
        transaction={editing}
        locked={editing ? lockedMonths.includes(ymOf(editing.date)) : false}
        options={options}
        defaults={defaults}
      />
    </>
  );
}
