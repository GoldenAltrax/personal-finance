/**
 * Net worth: accounts (assets and liabilities) with a balance snapshot per month.
 * `archived` on an account means closed (see setAccountClosed).
 *
 * You don't have to update every account every month: a month's net worth uses
 * each account's latest balance on or before that month. Balances are shown in
 * both currencies at that month's exchange rate (latest stored rate on or before
 * the month's last day).
 */
import { asc, eq, lte, max } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { CURRENCIES, netWorthAccounts, netWorthSnapshots, type Currency } from "@/db/schema";
import { addMonths, isYm, monthBounds, ymRange } from "@/lib/dates";
import { UserError, parseInput } from "@/lib/errors";
import { closestRate } from "@/lib/fx-rates";
import { convert, otherCurrency, parseAmount } from "@/lib/money";

export const ACCOUNT_NAME_MAX = 60;
export const ACCOUNT_TYPES = ["asset", "liability"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type Account = typeof netWorthAccounts.$inferSelect;
export type Snapshot = typeof netWorthSnapshots.$inferSelect;
/** An amount in both currencies; null when converting needs a rate we don't have. */
export type MaybeDual = Record<Currency, number | null>;

export const accountSchema = z.object({
  name: z
    .string("Give the account a name.")
    .trim()
    .min(1, "Give the account a name.")
    .max(ACCOUNT_NAME_MAX, `Names must be at most ${ACCOUNT_NAME_MAX} characters.`),
  type: z.enum(ACCOUNT_TYPES, "Choose asset or liability."),
  currency: z.enum(CURRENCIES, "Choose a currency."),
});
export const ACCOUNT_FIELDS = ["name", "type", "currency"] as const;

function getAccount(db: Db, id: number): Account {
  const account = db.select().from(netWorthAccounts).where(eq(netWorthAccounts.id, id)).get();
  if (!account) throw new UserError("That account no longer exists.");
  return account;
}

const hasSnapshots = (db: Db, accountId: number) =>
  !!db
    .select({ id: netWorthSnapshots.id })
    .from(netWorthSnapshots)
    .where(eq(netWorthSnapshots.accountId, accountId))
    .get();

export function createAccount(db: Db, input: unknown): Account {
  const a = parseInput(accountSchema, input);
  const next =
    (db
      .select({ n: max(netWorthAccounts.sortOrder) })
      .from(netWorthAccounts)
      .get()?.n ?? -1) + 1;
  return db
    .insert(netWorthAccounts)
    .values({ ...a, sortOrder: next })
    .returning()
    .get();
}

export function updateAccount(db: Db, id: number, input: unknown): Account {
  const a = parseInput(accountSchema, input);
  const existing = getAccount(db, id);
  if ((a.currency !== existing.currency || a.type !== existing.type) && hasSnapshots(db, id)) {
    throw new UserError(
      "This account has balances recorded, so its type and currency can't change. Add a new account instead.",
    );
  }
  return db.update(netWorthAccounts).set(a).where(eq(netWorthAccounts.id, id)).returning().get();
}

/**
 * Close an account: record a zero balance from `ym` on and hide it from the
 * balance editor. Earlier months keep their balances. Reopening just unhides it.
 */
export function setAccountClosed(db: Db, id: number, closed: boolean, ym: string): void {
  getAccount(db, id);
  db.transaction((tx) => {
    if (closed) {
      tx.insert(netWorthSnapshots)
        .values({
          accountId: id,
          ym,
          balanceMinor: 0,
          fxRateMicro: closestRate(tx, monthBounds(ym).end) ?? 0,
        })
        .onConflictDoUpdate({
          target: [netWorthSnapshots.accountId, netWorthSnapshots.ym],
          set: { balanceMinor: 0 },
        })
        .run();
    }
    tx.update(netWorthAccounts).set({ archived: closed }).where(eq(netWorthAccounts.id, id)).run();
  });
}

/** Delete an account and its balance history. */
export function deleteAccount(db: Db, id: number): void {
  getAccount(db, id);
  db.delete(netWorthAccounts).where(eq(netWorthAccounts.id, id)).run();
}

const balanceEntriesSchema = z
  .array(z.object({ accountId: z.coerce.number().int().positive(), balance: z.string().max(30) }))
  .max(500)
  .refine((l) => new Set(l.map((e) => e.accountId)).size === l.length, "Each account can appear once.");

/**
 * Record balances for a month. An empty balance leaves that account as it was;
 * "0" records a zero balance (e.g. a loan paid off).
 */
export function setBalances(db: Db, ym: string, entries: unknown): number {
  if (!isYm(ym)) throw new UserError("Choose a month.");
  const list = parseInput(balanceEntriesSchema, entries);
  const rate = closestRate(db, monthBounds(ym).end) ?? 0; // 0 = no rate stored yet
  let saved = 0;
  db.transaction((tx) => {
    for (const e of list) {
      if (!e.balance.trim()) continue;
      const account = getAccount(tx, e.accountId);
      const balance = parseAmount(e.balance);
      if (balance === null)
        throw new UserError(`${account.name}: enter a balance like 2,50,000 or 1,250.50.`);
      tx.insert(netWorthSnapshots)
        .values({ accountId: account.id, ym, balanceMinor: balance, fxRateMicro: rate })
        .onConflictDoUpdate({
          target: [netWorthSnapshots.accountId, netWorthSnapshots.ym],
          set: { balanceMinor: balance, fxRateMicro: rate },
        })
        .run();
      saved++;
    }
  });
  return saved;
}

// ---------------------------------------------------------------- reading (pure core)

export interface AccountBalance {
  account: Account;
  /** Latest balance on or before the month (always positive; `type` gives the sign). */
  balance: number;
  /** Month that balance was recorded in. */
  asOf: string;
  value: MaybeDual;
}

export interface MonthWorth {
  ym: string;
  assets: MaybeDual;
  liabilities: MaybeDual;
  net: MaybeDual;
}

function both(minor: number, from: Currency, rate: number | null): MaybeDual {
  const to = otherCurrency(from);
  return { [from]: minor, [to]: rate ? convert(minor, from, to, rate) : null } as MaybeDual;
}

const addMaybe = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

/** Each account's balance as of `ym` (accounts without any balance yet are left out). */
export function balancesAt(
  accounts: readonly Account[],
  snapshots: readonly Snapshot[],
  ym: string,
  rate: number | null,
): AccountBalance[] {
  const out: AccountBalance[] = [];
  for (const account of accounts) {
    let latest: Snapshot | undefined;
    for (const s of snapshots) {
      if (s.accountId === account.id && s.ym <= ym && (!latest || s.ym > latest.ym)) latest = s;
    }
    if (latest) {
      out.push({
        account,
        balance: latest.balanceMinor,
        asOf: latest.ym,
        value: both(latest.balanceMinor, account.currency, rate),
      });
    }
  }
  return out;
}

export function worthOf(ym: string, balances: readonly AccountBalance[]): MonthWorth {
  const sum = (type: AccountType): MaybeDual => {
    let inr: number | null = 0;
    let usd: number | null = 0;
    for (const b of balances) {
      if (b.account.type !== type) continue;
      inr = addMaybe(inr, b.value.INR);
      usd = addMaybe(usd, b.value.USD);
    }
    return { INR: inr, USD: usd };
  };
  const assets = sum("asset");
  const liabilities = sum("liability");
  const minus = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
  return {
    ym,
    assets,
    liabilities,
    net: { INR: minus(assets.INR, liabilities.INR), USD: minus(assets.USD, liabilities.USD) },
  };
}

// ---------------------------------------------------------------- loading

export function listAccounts(db: Db): Account[] {
  return db
    .select()
    .from(netWorthAccounts)
    .orderBy(asc(netWorthAccounts.sortOrder), asc(netWorthAccounts.id))
    .all();
}

export interface NetWorthView {
  ym: string;
  accounts: Account[];
  balances: AccountBalance[];
  current: MonthWorth;
  /** One point per month from the first recorded balance (at most `maxMonths`) up to `ym`. */
  series: MonthWorth[];
  /** Change since last month and since 12 months ago (null when there's nothing to compare). */
  change: { month: MaybeDual | null; year: MaybeDual | null };
}

export function loadNetWorth(db: Db, ym: string, { maxMonths = 36 } = {}): NetWorthView {
  const accounts = listAccounts(db);
  const snapshots = db.select().from(netWorthSnapshots).where(lte(netWorthSnapshots.ym, ym)).all();
  const rateFor = (m: string) => closestRate(db, monthBounds(m).end);

  const first = snapshots.reduce<string | null>((min, s) => (min === null || s.ym < min ? s.ym : min), null);
  const start =
    first === null ? ym : first < addMonths(ym, -(maxMonths - 1)) ? addMonths(ym, -(maxMonths - 1)) : first;
  // Closed accounts count too: they carry their zero balance from the month they closed.
  const series = ymRange(start, ym).map((m) => worthOf(m, balancesAt(accounts, snapshots, m, rateFor(m))));

  const balances = balancesAt(accounts, snapshots, ym, rateFor(ym));
  const current = worthOf(ym, balances);
  const diff = (a: MaybeDual, b: MaybeDual): MaybeDual => ({
    INR: a.INR === null || b.INR === null ? null : a.INR - b.INR,
    USD: a.USD === null || b.USD === null ? null : a.USD - b.USD,
  });
  const at = (m: string) => series.find((p) => p.ym === m);
  const monthAgo = at(addMonths(ym, -1));
  const yearAgo = at(addMonths(ym, -12));

  return {
    ym,
    accounts,
    balances,
    current,
    series,
    change: {
      month: monthAgo ? diff(current.net, monthAgo.net) : null,
      year: yearAgo ? diff(current.net, yearAgo.net) : null,
    },
  };
}
