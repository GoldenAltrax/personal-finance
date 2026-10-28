import { getDb } from "@/db";
import { requireApiSession } from "@/lib/auth/dal";
import { isIsoDate, todayIso } from "@/lib/dates";
import { fullExport, transactionsCsv } from "@/lib/export/export";

/**
 * GET /api/export?format=csv[&from=YYYY-MM-DD&to=YYYY-MM-DD]  transactions as CSV
 * GET /api/export?format=json                                  everything as JSON
 */
export async function GET(request: Request): Promise<Response> {
  const session = await requireApiSession();
  if (session instanceof Response) return session;

  const params = new URL(request.url).searchParams;
  const format = params.get("format");
  const date = (key: string) => {
    const v = params.get(key);
    return v && isIsoDate(v) ? v : null;
  };
  const stamp = todayIso();
  const headers = (type: string, filename: string) => ({
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "private, no-store",
  });

  if (format === "csv") {
    const from = date("from");
    const to = date("to");
    // A byte-order mark so Excel reads ₹ and other non-ASCII text correctly.
    const body = "﻿" + transactionsCsv(getDb(), { from, to });
    return new Response(body, {
      headers: headers("text/csv; charset=utf-8", `finance-transactions-${stamp}.csv`),
    });
  }
  if (format === "json") {
    return new Response(JSON.stringify(fullExport(getDb()), null, 2), {
      headers: headers("application/json; charset=utf-8", `finance-export-${stamp}.json`),
    });
  }
  return Response.json({ error: "format must be csv or json" }, { status: 400 });
}
