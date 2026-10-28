"use client";

import { useActionState, useState, useTransition, type ReactElement } from "react";
import { X } from "lucide-react";
import { AppearancePicker } from "@/components/appearance-picker";
import { CategoryIcon } from "@/components/category-icon";
import { ConfirmButton, FormError, useFormSubmit } from "@/components/forms";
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
import { Label } from "@/components/ui/label";
import { CURRENCIES, type Currency } from "@/db/enums";
import { formatDate } from "@/lib/format";
import type { Contribution, GoalView } from "@/lib/goals/goals";
import { formatMoney, minorToDecimalString } from "@/lib/money";
import { COLOR_PALETTE } from "@/lib/reference/appearance";
import { cn } from "@/lib/utils";
import {
  addContributionAction,
  archiveGoalAction,
  deleteContributionAction,
  deleteGoalAction,
  saveGoalAction,
} from "./actions";

const asInput = (minor: number) => minorToDecimalString(minor).replace(/\.00$/, "");

const formDataOf = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

// ---------------------------------------------------------------- create / edit

export function GoalDialog({
  goal,
  baseCurrency,
  trigger,
}: {
  goal?: GoalView;
  baseCurrency: Currency;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <GoalForm goal={goal} baseCurrency={baseCurrency} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function GoalForm({
  goal,
  baseCurrency,
  onDone,
}: {
  goal?: GoalView;
  baseCurrency: Currency;
  onDone: () => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? asInput(goal.targetMinor) : "");
  const [currency, setCurrency] = useState<Currency>(goal?.currency ?? baseCurrency);
  const [deadline, setDeadline] = useState(goal?.deadline ?? "");
  const [color, setColor] = useState(goal?.color ?? COLOR_PALETTE[5]);
  const [icon, setIcon] = useState(goal?.icon ?? "target");
  const [busy, startBusy] = useTransition();
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveGoalAction(prev, formData);
    if (next.ok) onDone();
    return next;
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{goal ? "Edit goal" : "New savings goal"}</DialogTitle>
      </DialogHeader>
      {goal ? <input type="hidden" name="id" value={goal.id} /> : null}

      <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
        <CategoryIcon icon={icon} color={color} />
        <span className="truncate font-medium">{name || "Preview"}</span>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="goal-name">Name</Label>
        <Input
          id="goal-name"
          name="name"
          required
          maxLength={60}
          autoComplete="off"
          placeholder="Emergency fund, new laptop…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="goal-target">Target</Label>
          <Input
            id="goal-target"
            name="target"
            inputMode="decimal"
            required
            autoComplete="off"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="goal-currency">Currency</Label>
          <NativeSelect
            id="goal-currency"
            name="currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
            className="w-24"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c === "INR" ? "₹ INR" : "$ USD"}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="goal-deadline">Target date (optional)</Label>
        <Input
          id="goal-deadline"
          type="date"
          name="deadline"
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
        />
      </div>
      <AppearancePicker color={color} icon={icon} onColor={setColor} onIcon={setIcon} />

      <FormError state={state} />
      <DialogFooter className="items-center sm:justify-between">
        {goal ? (
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                startBusy(async () => {
                  await archiveGoalAction(
                    formDataOf({ id: String(goal.id), archived: String(!goal.archived) }),
                  );
                  onDone();
                })
              }
            >
              {goal.archived ? "Restore" : "Archive"}
            </Button>
            <ConfirmButton
              confirmLabel="Delete goal and its history"
              onConfirm={() =>
                startBusy(async () => {
                  await deleteGoalAction(formDataOf({ id: String(goal.id) }));
                  onDone();
                })
              }
            >
              Delete
            </ConfirmButton>
          </div>
        ) : (
          <span />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
          <Button type="submit" disabled={pending || busy}>
            {goal ? "Save" : "Create goal"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

// ---------------------------------------------------------------- add / withdraw + history

export function MoneyDialog({
  goal,
  history,
  today,
  trigger,
}: {
  goal: GoalView;
  history: Contribution[];
  today: string;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <MoneyForm goal={goal} history={history} today={today} />
      </DialogContent>
    </Dialog>
  );
}

function MoneyForm({ goal, history, today }: { goal: GoalView; history: Contribution[]; today: string }) {
  const [direction, setDirection] = useState<"add" | "withdraw">("add");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await addContributionAction(prev, formData);
    if (next.ok) {
      setAmount("");
      setNote("");
    }
    return next;
  });
  const [removeState, removeAction] = useActionState(deleteContributionAction, {});

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{goal.name}</DialogTitle>
        <DialogDescription>
          {formatMoney(goal.progress.saved, goal.currency)} saved of{" "}
          {formatMoney(goal.targetMinor, goal.currency)}. Money here is tracked separately and doesn&apos;t
          count as spending.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={onSubmit} className="grid gap-3">
        <input type="hidden" name="goalId" value={goal.id} />
        <div
          role="radiogroup"
          aria-label="Direction"
          className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
        >
          {(
            [
              ["add", "Add money"],
              ["withdraw", "Withdraw"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className="cursor-pointer rounded-md py-1 text-center text-sm text-muted-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                type="radio"
                name="direction"
                value={value}
                checked={direction === value}
                onChange={() => setDirection(value)}
                className="sr-only"
              />
              {label}
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor={`money-amount-${goal.id}`}>Amount ({goal.currency})</Label>
            <Input
              id={`money-amount-${goal.id}`}
              name="amount"
              inputMode="decimal"
              required
              autoFocus
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`money-date-${goal.id}`}>Date</Label>
            <Input
              id={`money-date-${goal.id}`}
              type="date"
              name="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>
        <Input
          name="note"
          aria-label="Note"
          placeholder="Note (optional)"
          maxLength={200}
          autoComplete="off"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <FormError state={state} />
        <Button type="submit" disabled={pending}>
          {direction === "add" ? "Add to goal" : "Withdraw from goal"}
        </Button>
      </form>

      {history.length ? (
        <section aria-label="History" className="grid gap-1">
          <h3 className="text-sm font-medium">History</h3>
          <FormError state={removeState} />
          <ul className="divide-y divide-border text-sm">
            {history.map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-1.5">
                <span className="w-24 shrink-0 text-xs text-muted-foreground">{formatDate(c.date)}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{c.note}</span>
                <span
                  className={cn("tabular-nums", c.amountMinor > 0 ? "text-emerald-500" : "text-foreground")}
                >
                  {formatMoney(c.amountMinor, goal.currency, { signed: true })}
                </span>
                <form action={removeAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <Button type="submit" variant="ghost" size="icon-xs" aria-label="Remove entry">
                    <X />
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
