import { describe, expect, it } from "vitest";
import { filtersToQuery, parseFilters } from "./filters";

const NOW = "2026-10";

describe("parseFilters", () => {
  it("defaults to the current month and page 1", () => {
    expect(parseFilters({}, NOW)).toEqual({
      month: NOW,
      q: undefined,
      kind: undefined,
      category: undefined,
      method: undefined,
      tag: undefined,
      page: 1,
    });
  });

  it("reads valid values, taking the first of repeated params", () => {
    expect(
      parseFilters(
        {
          month: "2026-03",
          q: "  rent ",
          kind: "income",
          category: "4",
          method: "none",
          tag: ["7", "9"],
          page: "3",
        },
        NOW,
      ),
    ).toEqual({ month: "2026-03", q: "rent", kind: "income", category: 4, method: "none", tag: 7, page: 3 });
    expect(parseFilters({ month: "all", method: "12" }, NOW)).toMatchObject({ month: "all", method: 12 });
  });

  it("ignores anything malformed instead of erroring", () => {
    expect(
      parseFilters(
        {
          month: "2026-13",
          q: "x".repeat(101),
          kind: "transfer",
          category: "-1",
          method: "1.5",
          tag: "abc",
          page: "0",
        },
        NOW,
      ),
    ).toEqual(parseFilters({}, NOW));
    expect(parseFilters({ page: "99999999" }, NOW).page).toBe(1);
    expect(parseFilters({ q: "", category: "" }, NOW)).toMatchObject({ q: undefined, category: undefined });
  });
});

describe("filtersToQuery", () => {
  it("round-trips, dropping defaults", () => {
    const f = parseFilters({ month: "2026-03", q: "rent", method: "none", page: "2" }, NOW);
    expect(filtersToQuery(f, NOW)).toBe("?month=2026-03&q=rent&method=none&page=2");
    expect(filtersToQuery(parseFilters({}, NOW), NOW)).toBe("");
  });
});
