"use client";

import { useRef, useState, useTransition } from "react";
import { Lock } from "lucide-react";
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
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CURRENCIES, type TxnKind } from "@/db/enums";
import { ymOf } from "@/lib/dates";
import { formatRate, parseRate } from "@/lib/fx";
import { convert, formatMoney, minorToDecimalString, otherCurrency, parseAmount } from "@/lib/money";
import type { TransactionRow } from "@/lib/transactions/list";
import { cn } from "@/lib/utils";
import { setMonthLockAction } from "@/app/actions/months";
import { deleteTransactionAction, saveTransactionAction } from "./actions";
import type { EntryDefaults, TxnOptions } from "./types";

// Mirrors NOTE_MAX in lib/transactions (not imported: that module pulls in the database layer).
const NOTE_MAX = 200;

/** 129950 → "1299.50", 45000 → "450". */
const amountInput = (minor: number) => minorToDecimalString(minor).replace(/\.00$/, "");

export function TransactionDialog({
  open,
  onOpenChange,
  transaction,
  locked = false,
  options,
  defaults,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Omit to add a new transaction. */
  transaction?: TransactionRow | null;
  /** The transaction's month is locked. */
  locked?: boolean;
  options: TxnOptions;
  defaults: EntryDefaults;
  /** Called after each new transaction is added (the dialog stays open for the next one). */
  onSaved?: (defaults: EntryDefaults) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <TransactionForm
          key={transaction?.id ?? "new"}
          transaction={transaction ?? undefined}
          locked={locked}
          options={options}
          defaults={defaults}
          onSaved={onSaved}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function TransactionForm({
  transaction: t,
  locked,
  options,
  defaults,
  onSaved,
  onClose,
}: {
  transaction?: TransactionRow;
  locked: boolean;
  options: TxnOptions;
  defaults: EntryDefaults;
  onSaved?: (defaults: EntryDefaults) => void;
  onClose: () => void;
}) {
  // Every field is controlled and the form submits via useFormSubmit (see forms.tsx), so
  // the date, kind, currency, category and method stay put between saves for fast entry.
  const [kind, setKind] = useState<TxnKind>(t?.kind ?? defaults.kind);
  const [amount, setAmount] = useState(t ? amountInput(t.amountMinor) : "");
  const [currency, setCurrency] = useState(t?.currency ?? defaults.currency);
  const [date, setDate] = useState(t?.date ?? defaults.date);
  const [categoryId, setCategoryId] = useState(t ? String(t.category.id) : defaults.categoryId);
  const [paymentMethodId, setPaymentMethodId] = useState(
    t ? String(t.paymentMethod?.id ?? "") : defaults.paymentMethodId,
  );
  const [note, setNote] = useState(t?.note ?? "");
  const [tagText, setTagText] = useState(t ? t.tags.map((x) => x.name).join(", ") : "");
  const [fxRate, setFxRate] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [busy, startBusy] = useTransition();

  const categories = options.categories.filter(
    (c) => c.kind === kind && (!c.archived || c.id === t?.category.id),
  );
  const methods = options.paymentMethods.filter((m) => !m.archived || m.id === t?.paymentMethod?.id);

  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveTransactionAction(prev, formData);
    if (next.ok && t) {
      onClose();
    } else if (next.ok) {
      const category = options.categories.find((c) => String(c.id) === categoryId);
      setAdded(`Added ${formatMoney(parseAmount(amount) ?? 0, currency)} · ${category?.name ?? ""}`);
      setAmount("");
      setNote("");
      setTagText("");
      setFxRate("");
      onSaved?.({ kind, currency, date, categoryId, paymentMethodId });
      amountRef.current?.focus();
    } else {
      setAdded(null);
    }
    return next;
  });

  // Live "≈ $12.34" preview. Editing keeps the saved rate unless the date changes.
  const minor = parseAmount(amount);
  const rate = parseRate(fxRate) ?? (t && t.date === date ? t.fxRateMicro : options.latestRate);
  const preview =
    minor && rate
      ? formatMoney(convert(minor, currency, otherCurrency(currency), rate), otherCurrency(currency))
      : null;

  const usedTags = new Set(
    tagText
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const suggestions =
    locked && t ? [] : options.tags.filter((x) => !usedTags.has(x.name.toLowerCase())).slice(0, 8);
  const addTag = (name: string) =>
    setTagText((prev) =>
      prev.trim() && !prev.trim().endsWith(",") ? `${prev.trim()}, ${name}` : `${prev}${name}`,
    );

  const formDataOf = (fields: Record<string, string>) => {
    const formData = new FormData();
    for (const [k, v] of Object.entries(fields)) formData.set(k, v);
    return formData;
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t ? "Edit transaction" : "Add transaction"}</DialogTitle>
      </DialogHeader>
      {t ? <input type="hidden" name="id" value={t.id} /> : null}

      {locked && t ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3 text-sm">
          <Lock className="size-4 text-muted-foreground" aria-hidden />
          <span className="flex-1">This month is locked, so this transaction is read-only.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              startBusy(() => setMonthLockAction(formDataOf({ ym: ymOf(t.date), unlocked: "true" })))
            }
          >
            Unlock month
          </Button>
        </div>
      ) : null}

      <fieldset disabled={locked && !!t} className="grid gap-4 disabled:opacity-70">
        <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {(["expense", "income"] as const).map((k) => (
            <label
              key={k}
              className={cn(
                "cursor-pointer rounded-md py-1 text-center text-sm capitalize text-muted-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring",
                k === "income" && "has-checked:text-emerald-500",
              )}
            >
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => {
                  setKind(k);
                  if (!options.categories.some((c) => String(c.id) === categoryId && c.kind === k))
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
            <Label htmlFor="txn-amount">Amount</Label>
            <Input
              id="txn-amount"
              ref={amountRef}
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              required
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-10 text-lg tabular-nums md:text-lg"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="txn-currency">Currency</Label>
            <NativeSelect
              id="txn-currency"
              name="currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as typeof currency)}
              className="[&>select]:h-10 w-24"
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c === "INR" ? "₹ INR" : "$ USD"}
                </option>
              ))}
            </NativeSelect>
          </div>
          <p className="col-span-2 -mt-1 h-4 text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {preview ? `≈ ${preview} at ₹${formatRate(rate!)} per $1` : null}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="txn-category">Category</Label>
            <NativeSelect
              id="txn-category"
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
                  {c.archived ? " (archived)" : ""}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="txn-date">Date</Label>
            <Input
              id="txn-date"
              type="date"
              name="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="txn-method">Paid with</Label>
            <NativeSelect
              id="txn-method"
              name="paymentMethodId"
              value={paymentMethodId}
              onChange={(e) => setPaymentMethodId(e.target.value)}
            >
              <option value="">—</option>
              {methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.archived ? " (archived)" : ""}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="txn-note">Note</Label>
            <Input
              id="txn-note"
              name="note"
              autoComplete="off"
              maxLength={NOTE_MAX}
              placeholder="Optional"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="txn-tags">Tags</Label>
          <Input
            id="txn-tags"
            name="tags"
            autoComplete="off"
            placeholder="Comma separated, e.g. goa trip, work"
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
          />
          {suggestions.length ? (
            <div className="flex flex-wrap gap-1">
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => addTag(s.name)}
                  className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  #{s.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <details className="group text-sm">
          <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">
            Exchange rate
          </summary>
          <div className="mt-2 grid gap-1.5">
            <Label htmlFor="txn-rate">₹ per $1 on this date</Label>
            <Input
              id="txn-rate"
              name="fxRate"
              inputMode="decimal"
              autoComplete="off"
              placeholder={
                t && t.date === date
                  ? `${formatRate(t.fxRateMicro)} (saved)`
                  : `Automatic${options.latestRate ? ` (latest ${formatRate(options.latestRate)})` : ""}`
              }
              value={fxRate}
              onChange={(e) => setFxRate(e.target.value)}
              className="w-56"
            />
            <p className="text-xs text-muted-foreground">Leave empty to use the ECB rate for the date.</p>
          </div>
        </details>
      </fieldset>

      <FormError state={state} />
      {added && !state.error ? (
        <p role="status" className="text-sm text-emerald-500">
          {added}
        </p>
      ) : null}

      <DialogFooter className="items-center sm:justify-between">
        {t && !locked ? (
          <ConfirmButton
            onConfirm={() =>
              startBusy(async () => {
                await deleteTransactionAction(formDataOf({ id: String(t.id) }));
                onClose();
              })
            }
          >
            Delete
          </ConfirmButton>
        ) : (
          <p className="hidden text-xs text-muted-foreground sm:block">
            {t ? "" : "Enter adds · Esc closes"}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose render={<Button type="button" variant="outline" />}>
            {t ? "Cancel" : "Done"}
          </DialogClose>
          {locked && t ? null : (
            <Button type="submit" disabled={pending || busy}>
              {t ? "Save" : "Add"}
            </Button>
          )}
        </div>
      </DialogFooter>
    </form>
  );
}
