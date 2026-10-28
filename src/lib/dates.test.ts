import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  daysBetween,
  daysInMonth,
  isIsoDate,
  isMonthEditable,
  isYm,
  monthBounds,
  todayIso,
  ymRange,
} from "./dates";

describe("dates", () => {
  it("validates months and dates", () => {
    expect(isYm("2026-10")).toBe(true);
    expect(isYm("2026-13")).toBe(false);
    expect(isYm("2026-1")).toBe(false);
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2025-02-29")).toBe(false);
    expect(isIsoDate("2026-04-31")).toBe(false);
    expect(isIsoDate("2026-10-26T00:00")).toBe(false);
  });

  it("counts days in month incl. leap years", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it("adds months across year boundaries", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-10", -22)).toBe("2024-12");
    expect(addMonths("2026-10", 0)).toBe("2026-10");
  });

  it("builds inclusive ranges and bounds", () => {
    expect(ymRange("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(ymRange("2026-03", "2026-02")).toEqual([]);
    expect(monthBounds("2024-02")).toEqual({ start: "2024-02-01", end: "2024-02-29" });
  });

  it("formats today in local time", () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });

  it("locks past months unless unlocked", () => {
    expect(isMonthEditable("2026-09", "2026-10", false)).toBe(false);
    expect(isMonthEditable("2026-09", "2026-10", true)).toBe(true);
    expect(isMonthEditable("2026-10", "2026-10", false)).toBe(true);
    expect(isMonthEditable("2026-11", "2026-10", false)).toBe(true);
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(daysBetween("2026-10-01", "2026-10-27")).toBe(26);
    expect(daysBetween("2026-10-27", "2026-10-01")).toBe(-26);
    expect(() => addDays("2026-02-30", 1)).toThrow(RangeError);
  });
});
