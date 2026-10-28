import { describe, expect, it } from "vitest";
import {
  describeSchedule,
  nextOccurrence,
  occurrence,
  occurrencesBetween,
  timesPerYear,
  type Schedule,
} from "./schedule";

const rule = (s: Partial<Schedule>): Schedule => ({
  frequency: "monthly",
  interval: 1,
  startDate: "2026-01-31",
  endDate: null,
  dayOfMonth: null,
  ...s,
});

describe("occurrence", () => {
  it("clamps month-end days without drifting", () => {
    const s = rule({});
    expect([0, 1, 2, 3, 12, 13].map((n) => occurrence(s, n))).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31", // back to the 31st, not stuck on the 28th
      "2026-04-30",
      "2027-01-31",
      "2027-02-28",
    ]);
    expect(occurrence(rule({ startDate: "2028-01-31" }), 1)).toBe("2028-02-29");
  });

  it("honours an explicit day of month", () => {
    expect(occurrence(rule({ startDate: "2026-01-05", dayOfMonth: 30 }), 1)).toBe("2026-02-28");
  });

  it("steps every N months, weeks or years", () => {
    expect(occurrence(rule({ interval: 3, startDate: "2026-11-15" }), 1)).toBe("2027-02-15");
    expect(occurrence(rule({ frequency: "weekly", interval: 2, startDate: "2026-12-25" }), 1)).toBe(
      "2027-01-08",
    );
    expect(occurrence(rule({ frequency: "yearly", startDate: "2028-02-29" }), 1)).toBe("2029-02-28");
    expect(occurrence(rule({ frequency: "yearly", startDate: "2028-02-29" }), 4)).toBe("2032-02-29");
  });
});

describe("nextOccurrence", () => {
  it("returns the start date when asked before it", () => {
    expect(nextOccurrence(rule({ startDate: "2026-11-03" }), "2026-10-27")).toBe("2026-11-03");
  });

  it("includes the given date itself", () => {
    const s = rule({ startDate: "2026-01-03" });
    expect(nextOccurrence(s, "2026-10-03")).toBe("2026-10-03");
    expect(nextOccurrence(s, "2026-10-04")).toBe("2026-11-03");
  });

  it("finds the next month-end occurrence", () => {
    expect(nextOccurrence(rule({}), "2026-02-01")).toBe("2026-02-28");
    expect(nextOccurrence(rule({}), "2026-03-01")).toBe("2026-03-31");
  });

  it("works for weekly and multi-year intervals far from the start", () => {
    const weekly = rule({ frequency: "weekly", startDate: "2020-01-06" }); // a Monday
    expect(nextOccurrence(weekly, "2026-10-27")).toBe("2026-11-02");
    expect(
      nextOccurrence(rule({ frequency: "yearly", interval: 2, startDate: "2020-03-10" }), "2026-03-11"),
    ).toBe("2028-03-10");
  });

  it("returns null after the end date", () => {
    const s = rule({ startDate: "2026-01-10", endDate: "2026-03-10" });
    expect(nextOccurrence(s, "2026-03-10")).toBe("2026-03-10");
    expect(nextOccurrence(s, "2026-03-11")).toBeNull();
  });
});

describe("occurrencesBetween", () => {
  it("lists occurrences in a range, inclusive", () => {
    expect(occurrencesBetween(rule({ startDate: "2026-01-15" }), "2026-03-15", "2026-06-14")).toEqual([
      "2026-03-15",
      "2026-04-15",
      "2026-05-15",
    ]);
  });

  it("stops at the end date and respects the cap", () => {
    const s = rule({ frequency: "weekly", startDate: "2026-01-01", endDate: "2026-01-20" });
    expect(occurrencesBetween(s, "2026-01-01", "2026-12-31")).toEqual([
      "2026-01-01",
      "2026-01-08",
      "2026-01-15",
    ]);
    expect(
      occurrencesBetween(
        rule({ frequency: "weekly", startDate: "2000-01-01" }),
        "2000-01-01",
        "2099-01-01",
        5,
      ),
    ).toHaveLength(5);
  });

  it("is empty when the range is before the start", () => {
    expect(occurrencesBetween(rule({ startDate: "2027-01-01" }), "2026-01-01", "2026-12-31")).toEqual([]);
  });
});

describe("describeSchedule", () => {
  it("reads naturally", () => {
    expect(describeSchedule(rule({ startDate: "2026-01-03" }))).toBe("Every month on the 3rd");
    expect(describeSchedule(rule({ startDate: "2026-01-22" }))).toBe("Every month on the 22nd");
    expect(describeSchedule(rule({ startDate: "2026-01-11" }))).toBe("Every month on the 11th");
    expect(describeSchedule(rule({}))).toBe("Every month on the 31st (or last day)");
    expect(describeSchedule(rule({ frequency: "weekly", interval: 2, startDate: "2026-10-27" }))).toBe(
      "Every 2 weeks on Tuesday",
    );
    expect(describeSchedule(rule({ frequency: "yearly", startDate: "2026-03-10" }))).toBe(
      "Every year on 10 March",
    );
    expect(describeSchedule(rule({ interval: 3, startDate: "2026-01-01" }))).toBe(
      "Every 3 months on the 1st",
    );
  });

  it("counts occurrences per year", () => {
    expect(timesPerYear({ frequency: "monthly", interval: 1 })).toBe(12);
    expect(timesPerYear({ frequency: "monthly", interval: 3 })).toBe(4);
    expect(timesPerYear({ frequency: "weekly", interval: 2 })).toBe(26);
    expect(timesPerYear({ frequency: "yearly", interval: 1 })).toBe(1);
  });
});
