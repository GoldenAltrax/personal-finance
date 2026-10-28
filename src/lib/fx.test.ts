import { describe, expect, it, vi } from "vitest";
import { fetchUsdInrRange, fetchUsdInrRate } from "./fx-api";
import { formatRate, parseRate, rateForDate } from "./fx";

describe("parseRate / formatRate", () => {
  it.each([
    ["95.18", 95_180_000],
    ["95", 95_000_000],
    ["83.123456", 83_123_456],
    [" 0.5 ", 500_000],
  ])("parses %s", (input, micro) => {
    expect(parseRate(input)).toBe(micro);
  });

  it.each(["", "0", "0.000000", "-1", "1.1234567", "abc", "1e2"])("rejects %j", (input) => {
    expect(parseRate(input)).toBeNull();
  });

  it("formats", () => {
    expect(formatRate(95_180_000)).toBe("95.18");
    expect(formatRate(95_000_000)).toBe("95.00");
    expect(formatRate(83_123_456)).toBe("83.123456");
  });
});

describe("rateForDate", () => {
  const points = [
    { date: "2026-10-01", usdInrMicro: 1 },
    { date: "2026-10-02", usdInrMicro: 2 },
    { date: "2026-10-05", usdInrMicro: 5 },
  ];

  it("uses the exact date when present", () => {
    expect(rateForDate(points, "2026-10-02")).toBe(2);
  });

  it("falls back to the previous business day (weekends)", () => {
    expect(rateForDate(points, "2026-10-04")).toBe(2);
    expect(rateForDate(points, "2026-12-25")).toBe(5);
  });

  it("uses the earliest rate for dates before history", () => {
    expect(rateForDate(points, "2020-01-01")).toBe(1);
  });

  it("returns null with no data", () => {
    expect(rateForDate([], "2026-10-01")).toBeNull();
  });
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Frankfurter client", () => {
  it("fetches a single rate without float multiplication", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ amount: 1, base: "USD", date: "2026-10-23", rates: { INR: 94.94 } }),
    );
    await expect(fetchUsdInrRate("2026-10-25", fetchMock)).resolves.toEqual({
      date: "2026-10-23",
      usdInrMicro: 94_940_000,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.frankfurter.dev/v1/2026-10-25?base=USD&symbols=INR",
      expect.anything(),
    );
  });

  it("fetches a sorted range", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        amount: 1,
        base: "USD",
        start_date: "2025-10-01",
        end_date: "2025-10-03",
        rates: { "2025-10-03": { INR: 88.78 }, "2025-10-01": { INR: 88.72 } },
      }),
    );
    await expect(fetchUsdInrRange("2025-10-01", "2025-10-03", fetchMock)).resolves.toEqual([
      { date: "2025-10-01", usdInrMicro: 88_720_000 },
      { date: "2025-10-03", usdInrMicro: 88_780_000 },
    ]);
  });

  it("rejects malformed or failed responses", async () => {
    await expect(
      fetchUsdInrRate(
        "latest",
        vi.fn(async () => jsonResponse({ base: "EUR" })),
      ),
    ).rejects.toThrow();
    await expect(
      fetchUsdInrRate(
        "latest",
        vi.fn(async () => jsonResponse({}, 503)),
      ),
    ).rejects.toThrow(/503/);
  });
});
