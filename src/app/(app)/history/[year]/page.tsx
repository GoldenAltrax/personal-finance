import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { STATE_TEXT } from "@/components/budget-bar";
import { CategoryIcon } from "@/components/category-icon";
import { TrendChart } from "@/components/charts/trend-chart";
import { CurrencyToggle } from "@/components/currency-toggle";
import { Delta, Kpi } from "@/components/kpi";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import type { Currency } from "@/db/enums";
import { requireSession } from "@/lib/auth/dal";
import { savingsRate } from "@/lib/dashboard/dashboard";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { formatDate, formatPercent } from "@/lib/format";
import { loadYearSummary, parseYear } from "@/lib/history/history";
import { formatMoney, otherCurrency } from "@/lib/money";
import { formatYm } from "@/lib/months";
import { cn } from "@/lib/utils";
import { CategoryBars, LONG, comparisonLabel, monthDate, shortMonth } from "./year-parts";

export async function generateMetadata({ params }: PageProps<"/history/[year]">): Promise<Metadata> {
  const year = parseYear((await params).year);
  return { title: `${year ?? "Year"} summary · Finance` };
}

export default async function YearSummaryPage({ params, searchParams }: PageProps<"/history/[year]">) {
  await requireSession();
  const year = parseYear((await params).year);
  if (year === null) notFound();
  const sp = await searchParams;
  const base = env.BASE_CURRENCY;
  const cur: Currency = sp.cur === "USD" || sp.cur === "INR" ? sp.cur : base;
  const other = otherCurrency(cur);
  const today = todayIso();

  const s = loadYearSummary(getDb(), year, { base, cur, today });
  const href = (y: number, c: Currency = cur) => `/history/${y}${c !== base ? `?cur=${c}` : ""}`;
  const yearView = new URLSearchParams({
    ...(year !== Number(today.slice(0, 4)) ? { year: String(year) } : {}),
    ...(cur !== base ? { cur } : {}),
  }).toString();
  const prevLabel = comparisonLabel(year, s.covered);
  const partial = s.covered > 0 && s.covered < 12;
  const iconLink = buttonVariants({ variant: "ghost", size: "icon-sm" });
  const hasData = s.months.some((m) => m.count > 0);

  return (
    <main className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <PageHeader
        title={`${year} in review`}
        description={partial ? `January to ${LONG.format(monthDate(year, s.covered))} so far` : undefined}
        actions={<CurrencyToggle cur={cur} hrefFor={(c) => href(year, c)} />}
      />
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Link href={href(year - 1)} className={iconLink} aria-label="Previous year">
              <ChevronLeft />
            </Link>
            <span className="min-w-16 text-center text-lg font-semibold">{year}</span>
            <Link href={href(year + 1)} className={iconLink} aria-label="Next year">
              <ChevronRight />
            </Link>
          </div>
          <Link
            href={`/history${yearView ? `?${yearView}` : ""}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Month by month
          </Link>
        </div>

        {!hasData ? (
          <Card>
            <CardHeader>
              <CardTitle>Nothing recorded in {year}</CardTitle>
              <CardDescription>Transactions you add or import for {year} will show up here.</CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <>
            <section aria-label="Year totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi
                label="Income"
                value={formatMoney(s.totals.income[cur], cur, { whole: true })}
                sub={formatMoney(s.totals.income[other], other, { whole: true })}
                extra={
                  s.previous.hasData ? (
                    <Delta
                      current={s.totals.income[cur]}
                      previous={s.previous.income[cur]}
                      prevLabel={prevLabel}
                      upIsGood
                    />
                  ) : null
                }
              />
              <Kpi
                label="Spent"
                value={formatMoney(s.totals.expense[cur], cur, { whole: true })}
                sub={formatMoney(s.totals.expense[other], other, { whole: true })}
                extra={
                  s.previous.hasData ? (
                    <Delta
                      current={s.totals.expense[cur]}
                      previous={s.previous.expense[cur]}
                      prevLabel={prevLabel}
                      upIsGood={false}
                    />
                  ) : null
                }
              />
              <Kpi
                label="Saved"
                value={formatMoney(s.totals.saved[cur], cur, { whole: true, signed: true })}
                tone={s.totals.saved[cur] < 0 ? "text-red-500" : undefined}
                sub={
                  s.savingsRate === null
                    ? "No income recorded"
                    : `${formatPercent(s.savingsRate)} savings rate`
                }
              />
              <Kpi
                label="Average month"
                value={formatMoney(s.monthlyAverage[cur], cur, { whole: true })}
                sub={`spent, over ${s.covered} month${s.covered === 1 ? "" : "s"}`}
              />
            </section>

            <Card>
              <CardHeader>
                <CardTitle>Month by month</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-6">
                <TrendChart
                  currency={cur}
                  data={s.months.map((m) => ({
                    label: shortMonth(m.ym),
                    title: formatYm(m.ym),
                    income: m.income[cur],
                    expense: m.expense[cur],
                  }))}
                />
                <div>
                  <table className="w-full text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr>
                        <th scope="col" className="pb-2 text-left font-normal">
                          Month
                        </th>
                        <th scope="col" className="pb-2 text-right font-normal">
                          Income
                        </th>
                        <th scope="col" className="pb-2 text-right font-normal">
                          Spent
                        </th>
                        <th scope="col" className="pb-2 text-right font-normal">
                          Net
                        </th>
                        <th scope="col" className="hidden pb-2 text-right font-normal sm:table-cell">
                          Saved
                        </th>
                        <th scope="col" className="hidden pb-2 pl-3 text-right font-normal sm:table-cell">
                          Budget
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {s.months
                        .filter((m) => m.status !== "future")
                        .map((m) => {
                          const rate = savingsRate(m.income[cur], m.expense[cur]);
                          return (
                            <tr key={m.ym}>
                              <th scope="row" className="py-2 text-left font-normal">
                                <Link
                                  href={`/?month=${m.ym}${cur !== base ? `&cur=${cur}` : ""}`}
                                  className="hover:underline"
                                >
                                  {LONG.format(new Date(`${m.ym}-01T00:00:00Z`))}
                                </Link>
                              </th>
                              <td className="py-2 text-right">
                                {formatMoney(m.income[cur], cur, { whole: true })}
                              </td>
                              <td className="py-2 text-right">
                                {formatMoney(m.expense[cur], cur, { whole: true })}
                              </td>
                              <td className={cn("py-2 text-right", m.net[cur] < 0 && "text-red-500")}>
                                {formatMoney(m.net[cur], cur, { whole: true, signed: true })}
                              </td>
                              <td className="hidden py-2 text-right text-muted-foreground sm:table-cell">
                                {rate === null ? "—" : formatPercent(rate)}
                              </td>
                              <td className="hidden py-2 pl-3 text-right text-xs sm:table-cell">
                                {m.budgetState ? (
                                  <span className={STATE_TEXT[m.budgetState]}>
                                    {m.budgetState === "over" ? "Over" : "Within"}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                    <tfoot className="border-t border-border font-medium tabular-nums">
                      <tr>
                        <th scope="row" className="pt-2 text-left">
                          Total
                        </th>
                        <td className="pt-2 text-right">
                          {formatMoney(s.totals.income[cur], cur, { whole: true })}
                        </td>
                        <td className="pt-2 text-right">
                          {formatMoney(s.totals.expense[cur], cur, { whole: true })}
                        </td>
                        <td className="pt-2 text-right">
                          {formatMoney(s.totals.saved[cur], cur, { whole: true, signed: true })}
                        </td>
                        <td className="hidden pt-2 text-right text-muted-foreground sm:table-cell">
                          {s.savingsRate === null ? "—" : formatPercent(s.savingsRate)}
                        </td>
                        <td className="hidden pt-2 pl-3 text-right text-xs text-muted-foreground sm:table-cell">
                          {s.budgetRecord.budgetedMonths
                            ? `${s.budgetRecord.withinMonths}/${s.budgetRecord.budgetedMonths} within`
                            : "—"}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-4 lg:grid-cols-5">
              <Card className="lg:col-span-3">
                <CardHeader>
                  <CardTitle>Spending by category</CardTitle>
                  <CardDescription>
                    {s.previous.hasData ? `Compared with ${prevLabel}` : "Where the year's money went"}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {s.expenseByCategory.length ? (
                    <CategoryBars
                      items={s.expenseByCategory}
                      cur={cur}
                      total={s.totals.expense[cur]}
                      covered={s.covered}
                      hasPrevious={s.previous.hasData}
                      upIsGood={false}
                      prevLabel={prevLabel}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">No spending recorded.</p>
                  )}
                </CardContent>
              </Card>

              <div className="grid content-start gap-4 lg:col-span-2">
                <Card>
                  <CardHeader>
                    <CardTitle>Income by source</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {s.incomeByCategory.length ? (
                      <CategoryBars
                        items={s.incomeByCategory}
                        cur={cur}
                        total={s.totals.income[cur]}
                        covered={s.covered}
                        hasPrevious={s.previous.hasData}
                        upIsGood
                        prevLabel={prevLabel}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">No income recorded.</p>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Budget track record</CardTitle>
                    <CardDescription>
                      {s.budgetRecord.budgetedMonths
                        ? `Within budget in ${s.budgetRecord.withinMonths} of ${s.budgetRecord.budgetedMonths} budgeted month${s.budgetRecord.budgetedMonths === 1 ? "" : "s"}`
                        : "No budgets set this year"}
                    </CardDescription>
                  </CardHeader>
                  {s.budgetRecord.categories.length ? (
                    <CardContent>
                      <ul className="grid gap-2 text-sm">
                        {s.budgetRecord.categories.map((r) => (
                          <li key={r.category.id} className="flex items-center gap-2.5">
                            <CategoryIcon
                              icon={r.category.icon}
                              color={r.category.color}
                              className="size-7"
                            />
                            <span className="min-w-0 flex-1 truncate">{r.category.name}</span>
                            <span
                              className={cn(
                                "text-xs tabular-nums",
                                r.over ? "text-red-500" : "text-emerald-500",
                              )}
                            >
                              {r.over ? `over in ${r.over} of ${r.budgeted}` : `within all ${r.budgeted}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  ) : null}
                </Card>
              </div>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Largest expenses</CardTitle>
              </CardHeader>
              <CardContent>
                {s.largest.length ? (
                  <ol className="divide-y divide-border">
                    {s.largest.map((t) => (
                      <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                        <CategoryIcon icon={t.category.icon} color={t.category.color} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{t.note ?? t.category.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {formatDate(t.date)}
                            {t.note ? ` · ${t.category.name}` : ""}
                          </p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-medium">{formatMoney(t.value[cur], cur, { whole: true })}</p>
                          {t.currency !== cur ? (
                            <p className="text-xs text-muted-foreground">
                              {formatMoney(t.amountMinor, t.currency)}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted-foreground">No expenses recorded.</p>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
