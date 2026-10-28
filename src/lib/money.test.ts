import { describe, expect, it } from "vitest";
import {
  MAX_AMOUNT_MINOR,
  convert,
  dualAmount,
  formatMoney,
  minorToDecimalString,
  parseAmount,
  sumMinor,
} from "./money";

describe("parseAmount", () => {
  it.each([
    ["0", 0],
    ["12", 1200],
    ["12.5", 1250],
    ["12.05", 1205],
    ["12.", 1200],
    ["1,23,456.78", 12345678],
    ["1,000,000", 100000000],
    ["₹ 99", 9900],
    ["$1,000.05", 100005],
    ["  42.10  ", 4210],
  ])("%s → %d", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each(["", "abc", "-5", "1.234", "1e5", "12..3", ".5", "0x10", "1.2.3", "∞", "NaN"])(
    "rejects %j",
    (input) => {
      expect(parseAmount(input)).toBeNull();
    },
  );

  it("avoids float rounding (0.1 + 0.2 style inputs)", () => {
    expect(parseAmount("0.29")).toBe(29);
    expect(parseAmount("1.15")).toBe(115);
    expect(parseAmount("4.35")).toBe(435);
  });

  it("enforces the maximum amount", () => {
    expect(parseAmount(minorToDecimalString(MAX_AMOUNT_MINOR))).toBe(MAX_AMOUNT_MINOR);
    expect(parseAmount(minorToDecimalString(MAX_AMOUNT_MINOR + 1))).toBeNull();
  });
});

describe("minorToDecimalString", () => {
  it("is exact", () => {
    expect(minorToDecimalString(0)).toBe("0.00");
    expect(minorToDecimalString(5)).toBe("0.05");
    expect(minorToDecimalString(-12345)).toBe("-123.45");
    expect(minorToDecimalString(900719925474099)).toBe("9007199254740.99");
  });

  it("rejects non-integers", () => {
    expect(() => minorToDecimalString(1.5)).toThrow(TypeError);
  });
});

describe("formatMoney", () => {
  it("formats INR with lakh/crore grouping", () => {
    expect(formatMoney(12345678, "INR")).toBe("₹1,23,456.78");
    expect(formatMoney(1234567800, "INR", { whole: true })).toBe("₹1,23,45,678");
  });

  it("formats USD", () => {
    expect(formatMoney(123456, "USD")).toBe("$1,234.56");
    expect(formatMoney(-500, "USD")).toBe("-$5.00");
    expect(formatMoney(150, "USD", { whole: true })).toBe("$2");
  });

  it("supports signed and compact output", () => {
    expect(formatMoney(1000, "USD", { signed: true })).toBe("+$10.00");
    expect(formatMoney(0, "USD", { signed: true })).toBe("$0.00");
    expect(formatMoney(1250000_00, "INR", { compact: true })).toBe("₹12.5L");
    expect(formatMoney(12_300_00, "USD", { compact: true })).toBe("$12.3K");
  });
});

describe("convert", () => {
  const rate = 95_180_000; // ₹95.18 per $1

  it("is identity for the same currency", () => {
    expect(convert(12345, "INR", "INR", rate)).toBe(12345);
  });

  it("converts USD → INR", () => {
    expect(convert(100, "USD", "INR", rate)).toBe(9518); // $1 → ₹95.18
    expect(convert(4999, "USD", "INR", rate)).toBe(475805); // $49.99 → ₹4,758.05 (475,804.82 → rounds up)
  });

  it("converts INR → USD with half-away-from-zero rounding", () => {
    expect(convert(9518, "INR", "USD", rate)).toBe(100);
    expect(convert(100000, "INR", "USD", rate)).toBe(1051); // ₹1,000 → $10.506… → $10.51
    expect(convert(-100000, "INR", "USD", rate)).toBe(-1051);
  });

  it("rounds exact halves away from zero", () => {
    // A rate of 1.5 turns 1 cent into exactly 1.5 paise.
    expect(convert(1, "USD", "INR", 1_500_000)).toBe(2); // 1.5 → 2
    expect(convert(-1, "USD", "INR", 1_500_000)).toBe(-2);
    expect(convert(1, "USD", "INR", 1_400_000)).toBe(1); // 1.4 → 1
  });

  it("stays exact for amounts where float math would drift", () => {
    const big = 9_000_000_000_000; // $90bn in cents
    expect(convert(big, "USD", "INR", rate)).toBe(856_620_000_000_000);
  });

  it("round-trips small amounts within one minor unit", () => {
    for (const minor of [1, 99, 1234, 99999, 123456789]) {
      const back = convert(convert(minor, "INR", "USD", rate), "USD", "INR", rate);
      expect(Math.abs(back - minor)).toBeLessThanOrEqual(Math.ceil(rate / 1_000_000 / 2));
    }
  });

  it("rejects bad rates", () => {
    expect(() => convert(100, "USD", "INR", 0)).toThrow(RangeError);
    expect(() => convert(100, "USD", "INR", 1.5)).toThrow(RangeError);
  });
});

describe("dualAmount / sumMinor", () => {
  it("returns both currencies", () => {
    expect(dualAmount(100, "USD", 95_180_000)).toEqual({ USD: 100, INR: 9518 });
    expect(dualAmount(9518, "INR", 95_180_000)).toEqual({ INR: 9518, USD: 100 });
  });

  it("sums integers and rejects floats", () => {
    expect(sumMinor([1, 2, 3])).toBe(6);
    expect(() => sumMinor([1, 0.5])).toThrow(TypeError);
  });
});
