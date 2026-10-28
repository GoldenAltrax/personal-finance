"use client";

import { useState, useTransition, type ReactElement } from "react";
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
import { formatMoney } from "@/lib/money";
import type { Account, AccountType } from "@/lib/networth/networth";
import { closeAccountAction, deleteAccountAction, saveAccountAction, saveBalancesAction } from "./actions";

const formDataOf = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

// ---------------------------------------------------------------- account

export function AccountDialog({
  account,
  baseCurrency,
  defaultType = "asset",
  trigger,
}: {
  account?: Account;
  baseCurrency: Currency;
  defaultType?: AccountType;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-md">
        <AccountForm
          account={account}
          baseCurrency={baseCurrency}
          defaultType={defaultType}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function AccountForm({
  account,
  baseCurrency,
  defaultType,
  onDone,
}: {
  account?: Account;
  baseCurrency: Currency;
  defaultType: AccountType;
  onDone: () => void;
}) {
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? defaultType);
  const [currency, setCurrency] = useState<Currency>(account?.currency ?? baseCurrency);
  const [busy, startBusy] = useTransition();
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveAccountAction(prev, formData);
    if (next.ok) onDone();
    return next;
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{account ? "Edit account" : "New account"}</DialogTitle>
        <DialogDescription>
          Anything you own (bank accounts, investments, property) or owe (loans, card balances).
        </DialogDescription>
      </DialogHeader>
      {account ? <input type="hidden" name="id" value={account.id} /> : null}
      <div className="grid gap-1.5">
        <Label htmlFor="acct-name">Name</Label>
        <Input
          id="acct-name"
          name="name"
          required
          maxLength={60}
          autoComplete="off"
          placeholder="HDFC savings, Mutual funds, Home loan…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {(
          [
            ["asset", "Asset (I own)"],
            ["liability", "Liability (I owe)"],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className="cursor-pointer rounded-md py-1 text-center text-sm text-muted-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name="type"
              value={value}
              checked={type === value}
              onChange={() => setType(value)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="acct-currency">Currency</Label>
        <NativeSelect
          id="acct-currency"
          name="currency"
          value={currency}
          onChange={(e) => setCurrency(e.target.value as Currency)}
          className="w-32"
        >
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c === "INR" ? "₹ INR" : "$ USD"}
            </option>
          ))}
        </NativeSelect>
      </div>
      <FormError state={state} />
      <DialogFooter className="items-center sm:justify-between">
        {account ? (
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              title={account.archived ? undefined : "Records a zero balance from this month and hides it"}
              onClick={() =>
                startBusy(async () => {
                  await closeAccountAction(
                    formDataOf({ id: String(account.id), closed: String(!account.archived) }),
                  );
                  onDone();
                })
              }
            >
              {account.archived ? "Reopen" : "Close account"}
            </Button>
            <ConfirmButton
              confirmLabel="Delete with its history"
              onConfirm={() =>
                startBusy(async () => {
                  await deleteAccountAction(formDataOf({ id: String(account.id) }));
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
            {account ? "Save" : "Add account"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

// ---------------------------------------------------------------- balances

export interface BalanceRow {
  account: Account;
  /** Latest recorded balance and its month, as a hint. */
  last: { balance: number; asOf: string; label: string } | null;
}

export function BalancesDialog({
  rows,
  months,
  trigger,
}: {
  rows: BalanceRow[];
  /** Selectable months, newest first: [ym, label]. */
  months: [string, string][];
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg">
        <BalancesForm rows={rows} months={months} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function BalancesForm({
  rows,
  months,
  onDone,
}: {
  rows: BalanceRow[];
  months: [string, string][];
  onDone: () => void;
}) {
  const [ym, setYm] = useState(months[0][0]);
  const [values, setValues] = useState<string[]>(() => rows.map(() => ""));
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveBalancesAction(prev, formData);
    if (next.ok && !next.message) onDone();
    return next;
  });

  return (
    <form onSubmit={onSubmit} className="flex min-h-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Update balances</DialogTitle>
        <DialogDescription>
          Leave an account empty to keep its last balance. Enter 0 for one that&apos;s paid off.
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center gap-2">
        <Label htmlFor="balances-month">As of</Label>
        <NativeSelect
          id="balances-month"
          name="ym"
          value={ym}
          onChange={(e) => setYm(e.target.value)}
          className="w-44"
        >
          {months.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ul className="-mx-4 min-h-0 divide-y divide-border overflow-y-auto px-4">
        {rows.map((row, i) => (
          <li key={row.account.id} className="flex items-center gap-3 py-2">
            <input type="hidden" name="accountId" value={row.account.id} />
            <div className="min-w-0 flex-1">
              <label htmlFor={`bal-${row.account.id}`} className="block truncate text-sm font-medium">
                {row.account.name}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {row.account.type === "liability" ? "owed" : ""} {row.account.currency}
                </span>
              </label>
              <p className="truncate text-xs text-muted-foreground">
                {row.last
                  ? `${formatMoney(row.last.balance, row.account.currency, { whole: true })} in ${row.last.label}`
                  : "No balance yet"}
              </p>
            </div>
            <Input
              id={`bal-${row.account.id}`}
              name="balance"
              inputMode="decimal"
              autoComplete="off"
              placeholder="—"
              value={values[i]}
              onChange={(e) => setValues((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
              className="w-32 text-right tabular-nums"
            />
          </li>
        ))}
      </ul>
      <FormError state={state} />
      {state.message ? (
        <p role="status" className="text-sm text-muted-foreground">
          {state.message}
        </p>
      ) : null}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={pending}>
          Save balances
        </Button>
      </DialogFooter>
    </form>
  );
}
