"use client";

import { useActionState, useState } from "react";
import { BellRing, Repeat } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { FormError } from "@/components/forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { formatDue } from "@/lib/format";
import { formatMoney, minorToDecimalString } from "@/lib/money";
import type { Upcoming } from "@/lib/recurring/recurring";
import { cn } from "@/lib/utils";
import { markPaidAction, skipOccurrenceAction } from "./actions";

function MarkPaid({ item }: { item: Upcoming }) {
  // Controlled so a rejected amount stays in the field.
  const [amount, setAmount] = useState(minorToDecimalString(item.rule.amountMinor).replace(/\.00$/, ""));
  const [state, formAction, pending] = useActionState<ActionState, FormData>(markPaidAction, {});
  return (
    <form action={formAction} className="grid gap-1">
      <div className="flex items-center gap-1.5">
        <input type="hidden" name="id" value={item.rule.id} />
        <input type="hidden" name="date" value={item.date} />
        <Input
          name="amount"
          inputMode="decimal"
          autoComplete="off"
          aria-label={`Amount paid for ${item.rule.name}`}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="h-7 w-24 text-right tabular-nums"
        />
        <Button type="submit" size="sm" disabled={pending}>
          Paid
        </Button>
        <Button type="submit" size="sm" variant="ghost" formAction={skipOccurrenceAction} formNoValidate>
          Skip
        </Button>
      </div>
      <FormError state={state} />
    </form>
  );
}

export function UpcomingList({ items, today }: { items: Upcoming[]; today: string }) {
  return (
    <ul className="divide-y divide-border">
      {items.map((u) => (
        <li key={`${u.rule.id}-${u.date}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
          <CategoryIcon icon={u.rule.category.icon} color={u.rule.category.color} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{u.rule.name}</p>
            <p
              className={cn(
                "flex items-center gap-1.5 text-xs text-muted-foreground",
                u.overdue && "text-red-500",
              )}
            >
              {formatDue(u.date, today)}
              {u.rule.autoPost ? (
                <Badge variant="outline" className="h-4 px-1.5 text-[0.65rem]">
                  <Repeat aria-hidden /> auto
                </Badge>
              ) : (
                <Badge variant="outline" className="h-4 px-1.5 text-[0.65rem]">
                  <BellRing aria-hidden /> reminder
                </Badge>
              )}
            </p>
          </div>
          {u.actionable ? (
            <MarkPaid item={u} />
          ) : (
            <p
              className={cn(
                "text-sm font-medium tabular-nums",
                u.rule.kind === "income" && "text-emerald-500",
              )}
            >
              {u.rule.kind === "income" ? "+" : ""}
              {u.rule.autoPost ? "" : "≈ "}
              {formatMoney(u.rule.amountMinor, u.rule.currency)}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
