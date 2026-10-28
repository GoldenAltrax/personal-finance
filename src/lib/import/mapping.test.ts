import { describe, expect, it } from "vitest";
import { guessMapping, parseDate, parseSignedAmount, readRow, type Mapping } from "./mapping";

describe("parseDate", () => {
  it.each([
    ["2026-10-27", "YMD", "2026-10-27"],
    ["2026/1/5", "YMD", "2026-01-05"],
    ["27/10/2026", "DMY", "2026-10-27"],
    ["27-10-26", "DMY", "2026-10-27"],
    ["27.10.2026", "DMY", "2026-10-27"],
    ["10/27/2026", "MDY", "2026-10-27"],
    ["27 Oct 2026", "MDY", "2026-10-27"], // a month name wins over the chosen order
    ["27-Oct-2026", "DMY", "2026-10-27"],
    ["October 27, 2026", "DMY", "2026-10-27"],
    ["2026-10-27T14:30:00", "YMD", "2026-10-27"],
    ["27/10/2026 14:30", "DMY", "2026-10-27"],
  ] as const)("%s (%s) → %s", (raw, order, iso) => {
    expect(parseDate(raw, order)).toBe(iso);
  });

  it.each([
    ["31/02/2026", "DMY"],
    ["13/13/2026", "DMY"],
    ["27/10/2026", "MDY"],
    ["", "YMD"],
    ["yesterday", "YMD"],
    ["27 Foo 2026", "DMY"],
  ] as const)("rejects %s (%s)", (raw, order) => {
    expect(parseDate(raw, order)).toBeNull();
  });
});

describe("parseSignedAmount", () => {
  it.each([
    ["1,234.50", 1_234_50],
    ["-1234.5", -1_234_50],
    ["(1,234.50)", -1_234_50],
    ["₹ 1,23,456", 1_23_456_00],
    ["$12", 12_00],
    ["Rs. 500", 500_00],
    ["1,234.00 Dr", -1_234_00],
    ["500 CR", 500_00],
    ["Dr 99", -99_00],
    ["1.234,50", 1_234_50],
    ["12,5", 12_50],
    ["100-", -100_00],
    ["+7", 7_00],
    ["0.125", 12], // extra decimals are cut, not rounded up
    ["0", 0],
  ] as const)("%s → %i", (raw, minor) => {
    expect(parseSignedAmount(raw)).toBe(minor);
  });

  it.each(["", "abc", "1.2.3", "--5", "12e3"])("rejects %j", (raw) => {
    expect(parseSignedAmount(raw)).toBeNull();
  });
});

describe("readRow", () => {
  const base: Mapping = {
    delimiter: ",",
    hasHeader: true,
    date: 0,
    dateOrder: "DMY",
    amountMode: "signed",
    amount: 2,
    debit: null,
    credit: null,
    negativeMeans: "expense",
    description: 1,
    category: null,
    method: null,
    tags: null,
    currencyColumn: null,
    currency: "INR",
    defaultExpenseCategoryId: 1,
    defaultIncomeCategoryId: 2,
    defaultMethodId: null,
  };

  it("reads a signed amount: negative is spending by default", () => {
    expect(readRow(["27/10/2026", "  Swiggy   order ", "-450.00"], base)).toEqual({
      values: {
        date: "2026-10-27",
        kind: "expense",
        amount: 450_00,
        currency: "INR",
        note: "Swiggy order",
        categoryText: null,
        methodText: null,
        tags: [],
      },
    });
    expect(readRow(["27/10/2026", "Salary", "1,00,000"], base)).toMatchObject({ values: { kind: "income" } });
  });

  it("can treat positive amounts as spending (card statements)", () => {
    expect(readRow(["27/10/2026", "Amazon", "999"], { ...base, negativeMeans: "income" })).toMatchObject({
      values: { kind: "expense", amount: 999_00 },
    });
  });

  it("reads separate money-out and money-in columns", () => {
    const split: Mapping = { ...base, amountMode: "split", amount: null, debit: 2, credit: 3 };
    expect(readRow(["01/10/2026", "Rent", "32,000.00", ""], split)).toMatchObject({
      values: { kind: "expense", amount: 32_000_00 },
    });
    expect(readRow(["01/10/2026", "Salary", "", "1,50,000.00"], split)).toMatchObject({
      values: { kind: "income" },
    });
    expect(readRow(["01/10/2026", "Nothing", "", ""], split)).toEqual({ error: "The amount is zero." });
  });

  it("picks up currency, category, method and tags columns", () => {
    const m: Mapping = { ...base, currencyColumn: 3, category: 4, method: 5, tags: 6 };
    expect(
      readRow(["27/10/2026", "ChatGPT", "-20", "usd", "Subscriptions", "Card", "work; ai |x"], m),
    ).toMatchObject({
      values: {
        currency: "USD",
        categoryText: "Subscriptions",
        methodText: "Card",
        tags: ["work", "ai", "x"],
      },
    });
  });

  it("explains unusable rows", () => {
    expect(readRow(["31/02/2026", "x", "1"], base)).toEqual({ error: 'Can\'t read the date "31/02/2026".' });
    expect(readRow(["", "x", "1"], base)).toEqual({ error: "No date." });
    expect(readRow(["27/10/2026", "x", "abc"], base)).toEqual({ error: 'Can\'t read the amount "abc".' });
    expect(readRow(["27/10/2026", "x"], base)).toEqual({ error: "No amount." });
  });
});

describe("guessMapping", () => {
  it("recognises an HDFC-style statement", () => {
    const header = [
      "Date",
      "Narration",
      "Chq./Ref.No.",
      "Value Dt",
      "Withdrawal Amt.",
      "Deposit Amt.",
      "Closing Balance",
    ];
    expect(guessMapping(header, [["27/10/26", "UPI", "", "", "450", "", "1"]])).toMatchObject({
      date: 0,
      dateOrder: "DMY",
      amountMode: "split",
      debit: 4,
      credit: 5,
      description: 1,
      amount: null,
    });
  });

  it("recognises a single amount column, ISO dates and extra columns", () => {
    const header = ["Transaction Date", "Description", "Category", "Amount", "Currency", "Tags"];
    expect(guessMapping(header, [["2026-10-27", "x", "Food", "-1", "INR", ""]])).toMatchObject({
      date: 0,
      dateOrder: "YMD",
      amountMode: "signed",
      amount: 3,
      category: 2,
      currencyColumn: 4,
      tags: 5,
    });
  });

  it("spots month-first dates", () => {
    expect(
      guessMapping(
        ["Date", "Amount"],
        [
          ["10/27/2026", "1"],
          ["10/02/2026", "1"],
        ],
      ).dateOrder,
    ).toBe("MDY");
  });
});
