import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, toCsv } from "./csv";

describe("parseCsv", () => {
  it("parses plain rows, CRLF, a BOM and a missing final newline", () => {
    expect(parseCsv("﻿date,amount\r\n2026-10-01,100\r\n2026-10-02,200")).toEqual([
      ["date", "amount"],
      ["2026-10-01", "100"],
      ["2026-10-02", "200"],
    ]);
  });

  it("handles quotes, escaped quotes, delimiters and line breaks inside quotes", () => {
    expect(parseCsv('a,"b, c","say ""hi""","line\nbreak"\n')).toEqual([
      ["a", "b, c", 'say "hi"', "line\nbreak"],
    ]);
  });

  it("keeps empty fields and skips blank lines", () => {
    expect(parseCsv("a,,c\n\n,,\n")).toEqual([
      ["a", "", "c"],
      ["", "", ""],
    ]);
  });

  it("detects semicolons, tabs and pipes", () => {
    expect(detectDelimiter("Date;Amount;Note\n")).toBe(";");
    expect(detectDelimiter("Date\tAmount\n")).toBe("\t");
    expect(detectDelimiter('"a;b"|c|d')).toBe("|");
    expect(detectDelimiter("single")).toBe(",");
    expect(parseCsv("Date;Amount\n01/10/2026;1.234,50")).toEqual([
      ["Date", "Amount"],
      ["01/10/2026", "1.234,50"],
    ]);
  });
});

describe("toCsv", () => {
  it("quotes when needed and round-trips", () => {
    const rows = [
      ["note", "amount"],
      ['Dinner, "with" friends', 1299.5],
      ["multi\nline", -5],
    ];
    const csv = toCsv(rows);
    expect(csv).toBe('note,amount\r\n"Dinner, ""with"" friends",1299.5\r\n"multi\nline",-5');
    expect(parseCsv(csv)).toEqual(rows.map((r) => r.map(String)));
  });

  it("neutralises formulas hidden behind leading spaces", () => {
    expect(toCsv([[" =1+1", "\u00a0@SUM(A1)", "  -2", "a = b", "x-y"]])).toBe(
      "' =1+1,'\u00a0@SUM(A1),'  -2,a = b,x-y",
    );
  });

  it("neutralises cells that would run as spreadsheet formulas", () => {
    expect(toCsv([['=HYPERLINK("http://x")', "+1", "-2", "@SUM(A1)", "safe"]])).toBe(
      '"\'=HYPERLINK(""http://x"")",\'+1,\'-2,\'@SUM(A1),safe',
    );
    // Numbers stay numbers.
    expect(toCsv([[-12.5, null, undefined]])).toBe("-12.5,,");
  });
});
