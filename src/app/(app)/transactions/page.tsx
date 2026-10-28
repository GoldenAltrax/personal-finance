import type { Metadata } from "next";
import Link from "next/link";
import { LockBanner } from "@/components/lock-banner";
import { MonthNav } from "@/components/month-nav";
import { PageHeader } from "@/components/page-header";
import { Stat } from "@/components/stat";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import type { Currency } from "@/db/enums";
import { requireSession } from "@/lib/auth/dal";
import { todayIso, ymOf } from "@/lib/dates";
import { env } from "@/lib/env";
import { otherCurrency } from "@/lib/money";
import { formatYm, isMonthLocked } from "@/lib/months";
import { filtersToQuery, parseFilters } from "@/lib/transactions/filters";
import { listTransactions, type Totals } from "@/lib/transactions/list";
import { AddTransaction } from "./add-transaction";
import { FilterBar } from "./filter-bar";
import { loadTxnOptions } from "./options";
import { TransactionList } from "./transaction-list";

export const metadata: Metadata = { title: "Transactions · Finance" };

function Summary({ totals, base }: { totals: Totals; base: Currency }) {
  const other = otherCurrency(base);
  const net = {
    INR: totals.income.INR - totals.expense.INR,
    USD: totals.income.USD - totals.expense.USD,
  };
  return (
    <div className="grid grid-cols-3 gap-2">
      <Stat label="Income" minor={totals.income} base={base} other={other} />
      <Stat label="Spent" minor={totals.expense} base={base} other={other} />
      <Stat label="Net" minor={net} base={base} other={other} tone={net[base] < 0 ? "bad" : "good"} />
    </div>
  );
}

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const currentYm = ymOf(today);
  const filters = parseFilters(await searchParams, currentYm);
  const { rows, totals, page, pageCount } = listTransactions(db, filters);

  const { options, defaults } = loadTxnOptions(db, today);
  const lockedMonths = [...new Set(rows.map((r) => ymOf(r.date)))].filter((ym) => isMonthLocked(db, ym));
  const showLock = filters.month !== "all" && filters.month < currentYm;
  const pageHref = (p: number) => `/transactions${filtersToQuery({ ...filters, page: p }, currentYm)}`;

  return (
    <main className="mx-auto w-full max-w-4xl p-4 sm:p-6">
      <PageHeader
        title="Transactions"
        description={`${totals.count} transaction${totals.count === 1 ? "" : "s"}`}
        actions={<AddTransaction options={options} initialDefaults={defaults} />}
      />

      {options.categories.length === 0 ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Add categories first</CardTitle>
            <CardDescription>Every transaction needs a category.</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/settings/categories" className={buttonVariants()}>
              Set up categories
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4">
        <MonthNav
          month={filters.month}
          currentYm={currentYm}
          hrefFor={(month) => `/transactions${filtersToQuery({ ...filters, month, page: 1 }, currentYm)}`}
          allTime
        />
        <FilterBar filters={filters} currentYm={currentYm} options={options} />
        {showLock ? <LockBanner ym={filters.month} locked={isMonthLocked(db, filters.month)} /> : null}
        <Summary totals={totals} base={env.BASE_CURRENCY} />

        {rows.length ? (
          <TransactionList rows={rows} lockedMonths={lockedMonths} options={options} defaults={defaults} />
        ) : (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {filters.q || filters.kind || filters.category || filters.method || filters.tag
              ? "Nothing matches these filters."
              : `No transactions ${filters.month === "all" ? "yet" : `in ${formatYm(filters.month)}`}. Press N or use Add.`}
          </p>
        )}

        {pageCount > 1 ? (
          <nav aria-label="Pages" className="flex items-center justify-center gap-2 text-sm">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Newer
              </Link>
            ) : null}
            <span className="text-muted-foreground">
              Page {page} of {pageCount}
            </span>
            {page < pageCount ? (
              <Link href={pageHref(page + 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Older
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </main>
  );
}
