import { describe, expect, it } from "vitest";
import { formatDate, formatDay, formatDue } from "./format";

describe("date formatting", () => {
  it("formats calendar dates without shifting the day", () => {
    expect(formatDate("2026-10-27")).toBe("27 Oct 2026");
    expect(formatDay("2026-10-27")).toBe("Tue 27 Oct");
    expect(formatDay("2026-01-01")).toBe("Thu 1 Jan");
  });

  it("describes due dates relative to today", () => {
    expect(formatDue("2026-10-27", "2026-10-27")).toBe("Today");
    expect(formatDue("2026-10-28", "2026-10-27")).toBe("Tomorrow");
    expect(formatDue("2026-11-05", "2026-10-27")).toBe("Thu 5 Nov");
    expect(formatDue("2026-10-06", "2026-10-27")).toBe("Overdue · Tue 6 Oct");
    expect(formatDue("2027-03-10", "2026-10-27")).toBe("10 Mar 2027");
  });
});
