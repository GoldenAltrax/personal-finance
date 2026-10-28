import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { assertMonthEditable, formatYm, isMonthLocked, setMonthUnlocked } from "./months";

let db: AppDatabase;
beforeEach(() => {
  db = createTestDb();
});

const now = new Date("2026-10-15T12:00:00");

describe("month locking", () => {
  it("locks past months only", () => {
    expect(isMonthLocked(db, "2026-09", now)).toBe(true);
    expect(isMonthLocked(db, "2025-12", now)).toBe(true);
    expect(isMonthLocked(db, "2026-10", now)).toBe(false);
    expect(isMonthLocked(db, "2026-11", now)).toBe(false);
  });

  it("can be unlocked and locked again", () => {
    setMonthUnlocked(db, "2026-09", true);
    expect(isMonthLocked(db, "2026-09", now)).toBe(false);
    expect(() => assertMonthEditable(db, "2026-09", now)).not.toThrow();
    setMonthUnlocked(db, "2026-09", false);
    expect(() => assertMonthEditable(db, "2026-09", now)).toThrow("September 2026 is locked");
  });

  it("rejects malformed months", () => {
    expect(() => setMonthUnlocked(db, "2026-13", true)).toThrow(/Invalid month/);
  });

  it("formats month names", () => {
    expect(formatYm("2026-03")).toBe("March 2026");
  });
});
