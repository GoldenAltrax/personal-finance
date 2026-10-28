"use client";

import { useState, useTransition, type ReactElement } from "react";
import { ConfirmButton, FormError, useFormSubmit } from "@/components/forms";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CURRENCIES, type Currency, type TxnKind } from "@/db/enums";
import { minorToDecimalString } from "@/lib/money";
import type { RuleView } from "@/lib/recurring/recurring";
import { describeSchedule, type Frequency } from "@/lib/recurring/schedule";
import type { TxnOptions } from "../transactions/types";
import { deleteRuleAction, saveRuleAction } from "./actions";

const UNITS: Record<Frequency, [string, string]> = {
  weekly: ["week", "weeks"],
  monthly: ["month", "months"],
  yearly: ["year", "years"],
};

export function RuleDialog({
  rule,
  options,
  trigger,
  defaultSubscription = false,
  defaultCategoryId,
}: {
  /** Omit to create a new one. */
  rule?: RuleView;
  options: TxnOptions;
  trigger: ReactElement;
  defaultSubscription?: boolean;
  /** Preselected category for a new item. */
  defaultCategoryId?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <RuleForm
          rule={rule}
          options={options}
          defaultSubscription={defaultSubscription}
          defaultCategoryId={defaultCategoryId}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function RuleForm({
  rule,
  options,
  defaultSubscription,
  defaultCategoryId,
  onDone,
}: {
  rule?: RuleView;
  options: TxnOptions;
  defaultSubscription: boolean;
  defaultCategoryId?: number;
  onDone: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? "");
  const [kind, setKind] = useState<TxnKind>(rule?.kind ?? "expense");
  const [amount, setAmount] = useState(
    rule ? minorToDecimalString(rule.amountMinor).replace(/\.00$/, "") : "",
  );
  const [currency, setCurrency] = useState<Currency>(rule?.currency ?? options.baseCurrency);
  const [categoryId, setCategoryId] = useState(
    rule ? String(rule.categoryId) : defaultCategoryId ? String(defaultCategoryId) : "",
  );
  const [methodId, setMethodId] = useState(rule?.paymentMethodId ? String(rule.paymentMethodId) : "");
  const [frequency, setFrequency] = useState<Frequency>(rule?.frequency ?? "monthly");
  const [every, setEvery] = useState(String(rule?.interval ?? 1));
  const [startDate, setStartDate] = useState(rule?.startDate ?? options.today);
  const [endDate, setEndDate] = useState(rule?.endDate ?? "");
  const [autoPost, setAutoPost] = useState(rule?.autoPost ?? true);
  const [isSubscription, setIsSubscription] = useState(rule?.isSubscription ?? defaultSubscription);
  const [note, setNote] = useState(rule?.note ?? "");
  const [deleting, startDelete] = useTransition();
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveRuleAction(prev, formData);
    if (next.ok) onDone();
    return next;
  });

  const categories = options.categories.filter(
    (c) => c.kind === kind && (!c.archived || c.id === rule?.categoryId),
  );
  const methods = options.paymentMethods.filter((m) => !m.archived || m.id === rule?.paymentMethodId);
  const n = Number(every);
  const preview =
    startDate && Number.isInteger(n) && n >= 1
      ? describeSchedule({ frequency, interval: n, startDate, endDate: null, dayOfMonth: null })
      : null;

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{rule ? "Edit recurring item" : "New recurring item"}</DialogTitle>
      </DialogHeader>
      {rule ? <input type="hidden" name="id" value={rule.id} /> : null}

      <div className="grid gap-1.5">
        <Label htmlFor="rule-name">Name</Label>
        <Input
          id="rule-name"
          name="name"
          required
          maxLength={60}
          autoComplete="off"
          placeholder="Rent, Netflix, Electricity…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {(["expense", "income"] as const).map((k) => (
          <label
            key={k}
            className="cursor-pointer rounded-md py-1 text-center text-sm capitalize text-muted-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name="kind"
              value={k}
              checked={kind === k}
              onChange={() => {
                setKind(k);
                setCategoryId("");
              }}
              className="sr-only"
            />
            {k}
          </label>
        ))}
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="rule-amount">{autoPost ? "Amount" : "Usual amount"}</Label>
          <Input
            id="rule-amount"
            name="amount"
            inputMode="decimal"
            required
            autoComplete="off"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rule-currency">Currency</Label>
          <NativeSelect
            id="rule-currency"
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

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="rule-category">Category</Label>
          <NativeSelect
            id="rule-category"
            name="categoryId"
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="" disabled>
              {categories.length ? "Choose…" : `No ${kind} categories yet`}
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rule-method">Paid with</Label>
          <NativeSelect
            id="rule-method"
            name="paymentMethodId"
            value={methodId}
            onChange={(e) => setMethodId(e.target.value)}
          >
            <option value="">—</option>
            {methods.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Repeats</legend>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Every</span>
          <Input
            name="interval"
            type="number"
            min={1}
            max={52}
            required
            aria-label="Interval"
            value={every}
            onChange={(e) => setEvery(e.target.value)}
            className="w-16"
          />
          <NativeSelect
            name="frequency"
            aria-label="Unit"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as Frequency)}
            className="w-28"
          >
            {(Object.keys(UNITS) as Frequency[]).map((f) => (
              <option key={f} value={f}>
                {UNITS[f][n === 1 ? 0 : 1]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="rule-start">Starting</Label>
            <Input
              id="rule-start"
              type="date"
              name="startDate"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rule-end">Until (optional)</Label>
            <Input
              id="rule-end"
              type="date"
              name="endDate"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        </div>
        {preview ? <p className="text-xs text-muted-foreground">{preview}</p> : null}
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">On each due date</legend>
        {[
          { value: true, title: "Add it automatically", hint: "For fixed amounts like rent or Netflix." },
          {
            value: false,
            title: "Remind me",
            hint: "For bills that vary. You confirm the amount when you pay.",
          },
        ].map((o) => (
          <label
            key={String(o.value)}
            className="flex cursor-pointer gap-2.5 rounded-lg p-2.5 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary/70 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name="autoPostChoice"
              checked={autoPost === o.value}
              onChange={() => setAutoPost(o.value)}
              className="mt-0.5 accent-primary"
            />
            <span className="grid gap-0.5 text-sm">
              <span className="font-medium">{o.title}</span>
              <span className="text-xs text-muted-foreground">{o.hint}</span>
            </span>
          </label>
        ))}
        {autoPost ? <input type="hidden" name="autoPost" value="on" /> : null}
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="isSubscription"
          checked={isSubscription}
          onChange={(e) => setIsSubscription(e.target.checked)}
          className="size-4 accent-primary"
        />
        This is a subscription
      </label>

      <div className="grid gap-1.5">
        <Label htmlFor="rule-note">Note on each transaction</Label>
        <Input
          id="rule-note"
          name="note"
          maxLength={200}
          autoComplete="off"
          placeholder="Defaults to the name"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <FormError state={state} />
      <DialogFooter className="items-center sm:justify-between">
        {rule ? (
          <ConfirmButton
            confirmLabel="Delete (keeps past transactions)"
            onConfirm={() =>
              startDelete(async () => {
                const formData = new FormData();
                formData.set("id", String(rule.id));
                await deleteRuleAction(formData);
                onDone();
              })
            }
          >
            Delete
          </ConfirmButton>
        ) : (
          <span />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
          <Button type="submit" disabled={pending || deleting}>
            {rule ? "Save" : "Add"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
