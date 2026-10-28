import { describe, expect, it } from "vitest";
import {
  budgetState,
  cumulativeByDay,
  expectedSpend,
  monthProgress,
  projectedSpend,
  usedRatio,
} from "./math";

describe("budgetState", () => {
  it.each([
    [0, 10000, "ok"],
    [7999, 10000, "ok"],
    [8000, 10000, "warn"], // exactly 80% is amber
    [10000, 10000, "warn"], // spending the whole budget isn't over
    [10001, 10000, "over"],
    [0, 0, "ok"],
    [1, 0, "over"],
    [3, 3, "warn"],
    [2, 3, "ok"], // 66%
  ] as const)("spent %i of %i → %s", (spent, budget, state) => {
    expect(budgetState(spent, budget)).toBe(state);
  });

  it("doesn't lose precision near the threshold on large amounts", () => {
    // 80% of ₹1,000,000,000.01 is 80,000,000,000.8 paise.
    const budget = 100_000_000_001;
    expect(budgetState(80_000_000_000, budget)).toBe("ok");
    expect(budgetState(80_000_000_001, budget)).toBe("warn");
  });
});

describe("usedRatio", () => {
  it("is null for a zero budget", () => {
    expect(usedRatio(50, 0)).toBeNull();
    expect(usedRatio(150, 100)).toBe(1.5);
  });
});

describe("monthProgress", () => {
  it("counts elapsed days in the current month, all for past, none for future", () => {
    expect(monthProgress("2026-10", "2026-10-27")).toEqual({ elapsedDays: 27, totalDays: 31 });
    expect(monthProgress("2026-02", "2026-10-27")).toEqual({ elapsedDays: 28, totalDays: 28 });
    expect(monthProgress("2028-02", "2028-02-01")).toEqual({ elapsedDays: 1, totalDays: 29 });
    expect(monthProgress("2026-11", "2026-10-27")).toEqual({ elapsedDays: 0, totalDays: 30 });
  });
});

describe("pace", () => {
  it("spreads the budget evenly over the month", () => {
    expect(expectedSpend(31_000_00, 10, 31)).toBe(10_000_00);
    expect(expectedSpend(100, 1, 3)).toBe(33);
    expect(expectedSpend(100, 0, 30)).toBe(0);
  });

  it("projects month-end spend at the current rate", () => {
    expect(projectedSpend(10_000_00, 10, 30)).toBe(30_000_00);
    expect(projectedSpend(500, 0, 30)).toBe(500);
    expect(projectedSpend(100, 3, 31)).toBe(1033);
  });

  it("builds a cumulative series for every day of the month", () => {
    const series = cumulativeByDay(
      "2026-02",
      new Map([
        ["2026-02-01", 100],
        ["2026-02-03", 50],
        ["2026-02-28", 1],
        ["2026-03-01", 999],
      ]),
    );
    expect(series).toHaveLength(28);
    expect(series.slice(0, 4)).toEqual([100, 100, 150, 150]);
    expect(series.at(-1)).toBe(151);
  });
});
