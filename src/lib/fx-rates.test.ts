import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { fxRates } from "@/db/schema";
import { deleteManualRate, listRates, resolveRate, saveManualRate, storeFetchedRate } from "./fx-rates";

let db: AppDatabase;
beforeEach(() => {
  db = createTestDb();
});

// Local noon, so todayIso() is stable whatever TZ the tests run in.
const at = (date: string, hour = 12) => new Date(`${date}T${String(hour).padStart(2, "0")}:00:00`);

describe("resolveRate", () => {
  it("fetches once and then reuses the stored rate", async () => {
    const fetchRate = vi.fn(async (date: string) => ({ date, usdInrMicro: 95_000_000 }));
    const opts = { autoFetch: true, now: at("2026-10-27"), fetchRate };
    expect(await resolveRate(db, "2026-10-20", opts)).toBe(95_000_000);
    expect(await resolveRate(db, "2026-10-20", opts)).toBe(95_000_000);
    expect(fetchRate).toHaveBeenCalledTimes(1);
    expect(fetchRate).toHaveBeenCalledWith("2026-10-20");
  });

  it("covers a weekend with Friday's rate without refetching", async () => {
    // Asking for Sunday returns Friday's rate, stored under Friday.
    const fetchRate = vi.fn(async () => ({ date: "2026-10-23", usdInrMicro: 94_500_000 }));
    const opts = { autoFetch: true, now: at("2026-10-27"), fetchRate };
    expect(await resolveRate(db, "2026-10-25", opts)).toBe(94_500_000);
    expect(await resolveRate(db, "2026-10-24", opts)).toBe(94_500_000);
    expect(fetchRate).toHaveBeenCalledTimes(1);
  });

  it("asks for 'latest' for today and future dates, and retries after a few hours", async () => {
    // Today's rate isn't out yet, so the API answers with yesterday's.
    const fetchRate = vi.fn(async () => ({ date: "2026-10-26", usdInrMicro: 95_100_000 }));
    expect(
      await resolveRate(db, "2026-10-27", { autoFetch: true, now: at("2026-10-27", 9), fetchRate }),
    ).toBe(95_100_000);
    expect(fetchRate).toHaveBeenCalledWith("latest");
    await resolveRate(db, "2026-11-15", { autoFetch: true, now: at("2026-10-27", 10), fetchRate });
    expect(fetchRate).toHaveBeenCalledTimes(1);
    await resolveRate(db, "2026-10-27", { autoFetch: true, now: at("2026-10-27", 17), fetchRate });
    expect(fetchRate).toHaveBeenCalledTimes(2);
  });

  it("falls back to the closest stored rate when the fetch fails", async () => {
    storeFetchedRate(db, { date: "2026-01-05", usdInrMicro: 90_000_000 }, at("2026-01-05"));
    const fetchRate = vi.fn(async () => {
      throw new Error("offline");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await resolveRate(db, "2026-10-20", { autoFetch: true, now: at("2026-10-27"), fetchRate })).toBe(
      90_000_000,
    );
    // Before any stored history: the earliest known rate.
    expect(await resolveRate(db, "2025-06-01", { autoFetch: true, now: at("2026-10-27"), fetchRate })).toBe(
      90_000_000,
    );
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("never fetches when auto-fetch is off, and explains what to do when nothing is stored", async () => {
    const fetchRate = vi.fn();
    await expect(resolveRate(db, "2026-10-20", { autoFetch: false, fetchRate })).rejects.toThrow(
      /No exchange rate saved yet/,
    );
    expect(fetchRate).not.toHaveBeenCalled();
  });

  it("prefers a manual rate and never overwrites it with a fetched one", async () => {
    saveManualRate(db, { date: "2026-10-20", rate: "96.5" });
    storeFetchedRate(db, { date: "2026-10-20", usdInrMicro: 95_000_000 });
    const fetchRate = vi.fn();
    expect(await resolveRate(db, "2026-10-20", { autoFetch: true, now: at("2026-10-27"), fetchRate })).toBe(
      96_500_000,
    );
    expect(fetchRate).not.toHaveBeenCalled();
    expect(db.select().from(fxRates).all()).toMatchObject([{ source: "manual", usdInrMicro: 96_500_000 }]);
  });
});

describe("manual rates", () => {
  it("validates input", () => {
    expect(() => saveManualRate(db, { date: "2026-02-30", rate: "95" })).toThrow(/valid date/);
    expect(() => saveManualRate(db, { date: "2026-10-20", rate: "0.5" })).toThrow(/INR per 1 USD/);
    expect(() => saveManualRate(db, { date: "2026-10-20", rate: "abc" })).toThrow(/INR per 1 USD/);
  });

  it("overrides a fetched rate, and deleting only removes manual ones", () => {
    storeFetchedRate(db, { date: "2026-10-19", usdInrMicro: 95_000_000 });
    saveManualRate(db, { date: "2026-10-19", rate: "95.25" });
    expect(listRates(db)).toMatchObject([{ date: "2026-10-19", source: "manual", usdInrMicro: 95_250_000 }]);
    storeFetchedRate(db, { date: "2026-10-20", usdInrMicro: 95_000_000 });
    deleteManualRate(db, "2026-10-20");
    deleteManualRate(db, "2026-10-19");
    expect(listRates(db)).toMatchObject([{ date: "2026-10-20", source: "ecb" }]);
  });
});
