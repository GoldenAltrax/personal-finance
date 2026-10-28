import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { fxRates, netWorthSnapshots } from "@/db/schema";
import {
  createAccount,
  deleteAccount,
  listAccounts,
  loadNetWorth,
  setAccountClosed,
  setBalances,
  updateAccount,
} from "./networth";

let db: AppDatabase;
const rate = (date: string, inr: number) =>
  db
    .insert(fxRates)
    .values({ date, usdInrMicro: inr * 1_000_000, source: "manual", fetchedAt: new Date() })
    .run();

beforeEach(() => {
  db = createTestDb();
});

const acct = (name: string, type = "asset", currency = "INR") => createAccount(db, { name, type, currency });
const set = (ym: string, entries: [number, string][]) =>
  setBalances(
    db,
    ym,
    entries.map(([accountId, balance]) => ({ accountId: String(accountId), balance })),
  );

describe("accounts", () => {
  it("creates in order and validates", () => {
    acct("Savings");
    acct("Car loan", "liability");
    expect(listAccounts(db).map((a) => [a.name, a.type, a.sortOrder])).toEqual([
      ["Savings", "asset", 0],
      ["Car loan", "liability", 1],
    ]);
    expect(() => acct("")).toThrow(/name/);
    expect(() => acct("X", "loan")).toThrow(/asset or liability/);
    expect(() => acct("X", "asset", "EUR")).toThrow(/currency/);
  });

  it("can change type or currency only before any balance is recorded", () => {
    const a = acct("Brokerage");
    expect(updateAccount(db, a.id, { name: "US brokerage", type: "asset", currency: "USD" }).currency).toBe(
      "USD",
    );
    set("2026-10", [[a.id, "100"]]);
    expect(() =>
      updateAccount(db, a.id, { name: "US brokerage", type: "liability", currency: "USD" }),
    ).toThrow(/can't change/);
    expect(updateAccount(db, a.id, { name: "Schwab", type: "asset", currency: "USD" }).name).toBe("Schwab");
  });

  it("deleting removes the balance history", () => {
    const a = acct("Savings");
    set("2026-10", [[a.id, "100"]]);
    deleteAccount(db, a.id);
    expect(db.select().from(netWorthSnapshots).all()).toEqual([]);
  });
});

describe("balances", () => {
  it("records, overwrites, skips blanks and validates", () => {
    const a = acct("Savings");
    const b = acct("Cash");
    expect(
      set("2026-10", [
        [a.id, "1,00,000"],
        [b.id, ""],
      ]),
    ).toBe(1);
    set("2026-10", [[a.id, "1,20,000.50"]]);
    expect(db.select().from(netWorthSnapshots).all()).toMatchObject([
      { accountId: a.id, ym: "2026-10", balanceMinor: 1_20_000_50 },
    ]);
    expect(() => set("2026-10", [[a.id, "lots"]])).toThrow("Savings: enter a balance");
    expect(() => set("2026-13", [])).toThrow(/month/);
    expect(() => set("2026-10", [[999, "1"]])).toThrow(/no longer exists/);
  });
});

describe("loadNetWorth", () => {
  it("carries the latest balance forward and subtracts liabilities", () => {
    rate("2026-01-01", 100);
    const savings = acct("Savings");
    const us = acct("US stocks", "asset", "USD");
    const loan = acct("Car loan", "liability");
    set("2026-07", [
      [savings.id, "1,00,000"],
      [loan.id, "50,000"],
    ]);
    set("2026-08", [[us.id, "1,000"]]);
    set("2026-10", [
      [savings.id, "1,50,000"],
      [loan.id, "40,000"],
    ]);

    const nw = loadNetWorth(db, "2026-10");
    expect(nw.series.map((m) => [m.ym, m.net.INR])).toEqual([
      ["2026-07", 50_000_00],
      ["2026-08", 1_50_000_00], // + $1,000 at ₹100
      ["2026-09", 1_50_000_00], // nothing new: carried forward
      ["2026-10", 2_10_000_00],
    ]);
    expect(nw.current).toEqual({
      ym: "2026-10",
      assets: { INR: 2_50_000_00, USD: 2_500_00 },
      liabilities: { INR: 40_000_00, USD: 400_00 },
      net: { INR: 2_10_000_00, USD: 2_100_00 },
    });
    expect(nw.balances.map((b) => [b.account.name, b.asOf])).toEqual([
      ["Savings", "2026-10"],
      ["US stocks", "2026-08"],
      ["Car loan", "2026-10"],
    ]);
    expect(nw.change.month?.INR).toBe(60_000_00);
    expect(nw.change.year).toBeNull();
  });

  it("converts each month at that month's rate", () => {
    rate("2026-01-01", 80);
    rate("2026-10-15", 100);
    const us = acct("US stocks", "asset", "USD");
    set("2026-09", [[us.id, "1,000"]]);
    const nw = loadNetWorth(db, "2026-10");
    expect(nw.series.map((m) => m.net.INR)).toEqual([80_000_00, 1_00_000_00]);
  });

  it("without any rate, only same-currency totals are known", () => {
    const a = acct("Savings");
    const us = acct("US", "asset", "USD");
    set("2026-10", [
      [a.id, "100"],
      [us.id, "1"],
    ]);
    expect(loadNetWorth(db, "2026-10").current.net).toEqual({ INR: null, USD: null });
    deleteAccount(db, us.id);
    expect(loadNetWorth(db, "2026-10").current.net).toEqual({ INR: 100_00, USD: null });
  });

  it("closing an account zeroes it from that month on but keeps history", () => {
    rate("2026-01-01", 100);
    const car = acct("Old car");
    set("2026-08", [[car.id, "3,00,000"]]);
    setAccountClosed(db, car.id, true, "2026-10");
    const nw = loadNetWorth(db, "2026-10");
    expect(nw.series.map((m) => m.net.INR)).toEqual([3_00_000_00, 3_00_000_00, 0]);
    expect(listAccounts(db)[0].archived).toBe(true);
    setAccountClosed(db, car.id, false, "2026-10");
    expect(listAccounts(db)[0].archived).toBe(false);
  });

  it("caps the series length and is empty-safe", () => {
    expect(loadNetWorth(db, "2026-10")).toMatchObject({
      series: [{ ym: "2026-10", net: { INR: 0, USD: 0 } }],
      balances: [],
    });
    const a = acct("Savings");
    set("2020-01", [[a.id, "1"]]);
    const nw = loadNetWorth(db, "2026-10", { maxMonths: 24 });
    expect(nw.series).toHaveLength(24);
    expect(nw.series[0].ym).toBe("2024-11");
    expect(nw.series[0].assets.INR).toBe(1_00);
    expect(nw.change.year?.INR).toBe(0);
  });
});
