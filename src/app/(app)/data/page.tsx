import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileUp } from "lucide-react";
import { ConfirmButton } from "@/components/forms";
import { PageHeader } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { listImports, listMappings } from "@/lib/import/import";
import { deleteMappingAction, undoImportAction } from "./actions";

export const metadata: Metadata = { title: "Import & export · Finance" };

export default async function DataPage() {
  await requireSession();
  const db = getDb();
  const past = listImports(db);
  const mappings = listMappings(db);
  const year = todayIso().slice(0, 4);

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <PageHeader
        title="Import & export"
        description="Bring in bank statements as CSV, or take your data with you."
      />
      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Import a CSV</CardTitle>
            <CardDescription>
              Most bank and card statement exports work. You pick which column is the date, the amount and the
              description, check every row, then import. Re-importing the same file never adds rows twice.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/data/import" className={buttonVariants()}>
              <FileUp /> Import a CSV
            </Link>
          </CardContent>
        </Card>

        {past.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Past imports</CardTitle>
              <CardDescription>Undo removes every transaction that import added.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {past.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{i.filename}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(todayIso(i.createdAt))} · {i.importedCount} of {i.rowCount} rows added
                        {i.remaining !== i.importedCount ? ` · ${i.remaining} still there` : ""}
                        {i.mapping ? ` · "${i.mapping}" mapping` : ""}
                      </p>
                    </div>
                    <form action={undoImportAction}>
                      <input type="hidden" name="id" value={i.id} />
                      <ConfirmButton confirmLabel={`Remove ${i.remaining} transactions`}>Undo</ConfirmButton>
                    </form>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        {mappings.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Saved mappings</CardTitle>
              <CardDescription>Pick one when importing to skip setting up columns again.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {mappings.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className="flex-1 truncate font-medium">{m.name}</span>
                    <form action={deleteMappingAction}>
                      <input type="hidden" name="id" value={m.id} />
                      <ConfirmButton>Delete</ConfirmButton>
                    </form>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Export</CardTitle>
            <CardDescription>
              CSV opens in any spreadsheet and has every amount in both currencies. JSON has everything
              you&apos;ve entered (not your login), for a backup or moving to another tool.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap gap-2">
              <a href="/api/export?format=csv" className={buttonVariants({ variant: "outline" })} download>
                <Download /> All transactions (CSV)
              </a>
              <a
                href={`/api/export?format=csv&from=${year}-01-01&to=${year}-12-31`}
                className={buttonVariants({ variant: "outline" })}
                download
              >
                <Download /> {year} only (CSV)
              </a>
              <a href="/api/export?format=json" className={buttonVariants({ variant: "outline" })} download>
                <Download /> Everything (JSON)
              </a>
            </div>
            <form action="/api/export" method="get" className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="format" value="csv" />
              <div className="grid gap-1.5">
                <Label htmlFor="export-from">From</Label>
                <Input id="export-from" type="date" name="from" className="w-40" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="export-to">To</Label>
                <Input id="export-to" type="date" name="to" className="w-40" />
              </div>
              <Button type="submit" variant="outline">
                <Download /> Date range (CSV)
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
