"use client";

import { useActionState, useState, type ReactElement } from "react";
import { Copy } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { FormError, useFormSubmit } from "@/components/forms";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CURRENCIES, type Currency } from "@/db/enums";
import { convert, formatMoney, parseAmount, sumMinor } from "@/lib/money";
import { copyLastMonthAction, saveBudgetsAction } from "./actions";

export interface EditorRow {
  category: { id: number; name: string; color: string; icon: string; archived: boolean };
  /** Current budget as typed text ("" = none). */
  amount: string;
  currency: Currency;
  /** Last month's spending in the base currency, as a hint. */
  lastSpent: number;
}

export function BudgetEditor({
  ym,
  monthLabel,
  rows,
  base,
  rate,
  trigger,
}: {
  ym: string;
  monthLabel: string;
  rows: EditorRow[];
  base: Currency;
  rate: number | null;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg">
        <EditorForm
          ym={ym}
          monthLabel={monthLabel}
          rows={rows}
          base={base}
          rate={rate}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function EditorForm({
  ym,
  monthLabel,
  rows,
  base,
  rate,
  onDone,
}: {
  ym: string;
  monthLabel: string;
  rows: EditorRow[];
  base: Currency;
  rate: number | null;
  onDone: () => void;
}) {
  const [values, setValues] = useState(() => rows.map((r) => ({ amount: r.amount, currency: r.currency })));
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveBudgetsAction(prev, formData);
    if (next.ok) onDone();
    return next;
  });

  const update = (i: number, patch: Partial<(typeof values)[number]>) =>
    setValues((prev) => prev.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  // Live total in the base currency; other-currency budgets need a rate to count.
  const total = sumMinor(
    values.map((v) => {
      const minor = parseAmount(v.amount) ?? 0;
      if (v.currency === base) return minor;
      return rate ? convert(minor, v.currency, base, rate) : 0;
    }),
  );

  return (
    <form onSubmit={onSubmit} className="flex min-h-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Budgets for {monthLabel}</DialogTitle>
        <DialogDescription>
          Leave a category empty for no budget. 0 means &ldquo;spend nothing&rdquo;.
        </DialogDescription>
      </DialogHeader>
      <input type="hidden" name="ym" value={ym} />

      <ul className="-mx-4 min-h-0 divide-y divide-border overflow-y-auto px-4">
        {rows.map((row, i) => (
          <li key={row.category.id} className="flex items-center gap-3 py-2">
            <input type="hidden" name="categoryId" value={row.category.id} />
            <CategoryIcon icon={row.category.icon} color={row.category.color} />
            <div className="min-w-0 flex-1">
              <label htmlFor={`budget-${row.category.id}`} className="block truncate text-sm font-medium">
                {row.category.name}
                {row.category.archived ? <span className="text-muted-foreground"> (archived)</span> : null}
              </label>
              {row.lastSpent ? (
                <p className="truncate text-xs text-muted-foreground">
                  {formatMoney(row.lastSpent, base, { whole: true })} last month
                </p>
              ) : null}
            </div>
            <Input
              id={`budget-${row.category.id}`}
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="—"
              value={values[i].amount}
              onChange={(e) => update(i, { amount: e.target.value })}
              className="w-24 text-right tabular-nums sm:w-28"
            />
            <NativeSelect
              name="currency"
              aria-label={`${row.category.name} currency`}
              value={values[i].currency}
              onChange={(e) => update(i, { currency: e.target.value as Currency })}
              className="w-16"
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c === "INR" ? "₹" : "$"}
                </option>
              ))}
            </NativeSelect>
          </li>
        ))}
      </ul>

      <FormError state={state} />
      <DialogFooter className="flex-row items-center justify-between">
        <p className="text-sm tabular-nums">
          Total <span className="font-semibold">{formatMoney(total, base, { whole: true })}</span>
        </p>
        <div className="flex gap-2">
          <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
          <Button type="submit" disabled={pending}>
            Save
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

export function CopyLastMonthButton({ ym, label }: { ym: string; label: string }) {
  const [state, formAction, pending] = useActionState(copyLastMonthAction, {});
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="ym" value={ym} />
      <Button type="submit" variant="outline" disabled={pending}>
        <Copy /> {label}
      </Button>
      {state.message ? (
        <p role="status" className="text-sm text-muted-foreground">
          {state.message}
        </p>
      ) : null}
      <FormError state={state} />
    </form>
  );
}
