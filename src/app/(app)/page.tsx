import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { BudgetLineRow, STATE_TEXT } from "@/components/budget-bar";
import { CategoryIcon } from "@/components/category-icon";
import { CurrencyToggle } from "@/components/currency-toggle";
import { InsightList } from "@/components/insight-list";
import { Delta, Kpi } from "@/components/kpi";
import { PaceChart } from "@/components/charts/pace-chart";
import { SpendingDonut } from "@/components/charts/spending-donut";
import { TrendChart } from "@/components/charts/trend-chart";
import { MonthNav } from "@/components/month-nav";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import type { Currency } from "@/db/enums";
import { requireSession } from "@/lib/auth/dal";
import type { BudgetLine } from "@/lib/budgets/budgets";
import { isYm, prevYm, todayIso, ymOf } from "@/lib/dates";
import { loadDashboard, savingsRate, type Dual } from "@/lib/dashboard/dashboard";
import { env } from "@/lib/env";
import { formatPercent } from "@/lib/format";
import { loadInsights } from "@/lib/insights/insights";
import { formatMoney, otherCurrency } from "@/lib/money";
import { formatYm, isMonthLocked } from "@/lib/months";
import { listRules, upcoming } from "@/lib/recurring/recurring";
import { listTransactions } from "@/lib/transactions/list";
import { cn } from "@/lib/utils";
import { UpcomingList } from "./recurring/upcoming-list";
import { AddTransaction } from "./transactions/add-transaction";
import { loadTxnOptions } from "./transactions/options";
import { TransactionList } from "./transactions/transaction-list";

export const metadata: Metadata = { title: "Dashboard · Finance" };

const BILL_DAYS = 14;

const SHORT_MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const shortMonth = (ym: string) => SHORT_MONTH.format(new Date(`${ym}-01T00:00:00Z`));
/** How close a budget is to its limit; a zero budget that's been spent in counts as fully over. */
const urgency = (l: BudgetLine) => l.ratio ?? (l.state === "over" ? Infinity : 0);

export default async function Dashboard({ searchParams }: PageProps<"/">) {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const currentYm = ymOf(today);
  const params = await searchParams;
  const ym = typeof params.month === "string" && isYm(params.month) ? params.month : currentYm;
  const base = env.BASE_CURRENCY;
  const cur: Currency = params.cur === "USD" || params.cur === "INR" ? params.cur : base;
  const other = otherCurrency(cur);

  const href = (m: string, c: Currency) => {
    const q = new URLSearchParams();
    if (m !== currentYm) q.set("month", m);
    if (c !== base) q.set("cur", c);
    const s = q.toString();
    return s ? `/?${s}` : "/";
  };
  const txnHref = (categoryId: number) =>
    `/transactions?${new URLSearchParams({ month: ym, category: String(categoryId) })}`;

  const d = loadDashboard(db, ym, { cur, base, today });
  const { options, defaults } = loadTxnOptions(db, today);
  const recent = listTransactions(db, { month: "all", page: 1 }, 8).rows;
  const lockedMonths = [...new Set(recent.map((r) => ymOf(r.date)))].filter((m) => isMonthLocked(db, m));
  const prevLabel = shortMonth(prevYm(ym));
  const monthLabel = formatYm(ym);

  const income = d.totals.income;
  const spent = d.totals.expense;
  const rate = savingsRate(income[cur], spent[cur]);
  const saved: Dual = { INR: income.INR - spent.INR, USD: income.USD - spent.USD };
  const budget = d.budget;
  // Budget figures exist in the viewing currency when it's the base one or a rate is known.
  const budgetIn = (c: Currency) => c === base || budget.secondary === c;
  const budgetCur = budgetIn(cur) ? cur : base;
  const todayPoint = d.pace.findLast((p) => p.actual !== null);

  // Bills are about now, so they only show on the current month.
  const soon = ym === currentYm ? upcoming(listRules(db), { today, days: BILL_DAYS }) : [];
  const overdue = soon.filter((u) => u.overdue).length;

  // Insights are about now, like bills: current month only.
  const topInsights = ym === currentYm ? loadInsights(db, { today, base }).slice(0, 3) : [];

  const isEmpty = options.categories.length === 0 || (recent.length === 0 && spent[cur] === 0);

  return (
    <main className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      <PageHeader
        title="Dashboard"
        actions={
          <>
            <CurrencyToggle cur={cur} hrefFor={(c) => href(ym, c)} />
            <AddTransaction options={options} initialDefaults={defaults} />
          </>
        }
      />
      <div className="grid gap-4">
        <MonthNav month={ym} currentYm={currentYm} hrefFor={(m) => href(m, cur)} />

        {isEmpty ? (
          <Card>
            <CardHeader>
              <CardTitle>Getting started</CardTitle>
              <CardDescription>
                {options.categories.length === 0
                  ? "Set up categories, then add your first transaction. Press N anywhere on this page to add one."
                  : "Add your first transaction (press N), then set budgets to see how the month is going."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {options.categories.length === 0 ? (
                <Link href="/settings/categories" className={buttonVariants()}>
                  Set up categories
                </Link>
              ) : (
                <Link href="/budgets" className={buttonVariants({ variant: "outline" })}>
                  Set budgets
                </Link>
              )}
            </CardContent>
          </Card>
        ) : null}

        <section aria-label="Month summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            label="Income"
            value={formatMoney(income[cur], cur, { whole: true })}
            sub={formatMoney(income[other], other, { whole: true })}
            extra={
              <Delta
                current={income[cur]}
                previous={d.previousTotals.income[cur]}
                prevLabel={prevLabel}
                upIsGood
              />
            }
          />
          <Kpi
            label="Spent"
            value={formatMoney(spent[cur], cur, { whole: true })}
            sub={formatMoney(spent[other], other, { whole: true })}
            extra={
              <Delta
                current={spent[cur]}
                previous={d.previousTotals.expense[cur]}
                prevLabel={prevLabel}
                upIsGood={false}
              />
            }
          />
          {budget.state ? (
            <Kpi
              label={budget.totals.remaining[budgetCur] < 0 ? "Over budget" : "Budget remaining"}
              value={formatMoney(Math.abs(budget.totals.remaining[budgetCur]), budgetCur, { whole: true })}
              tone={STATE_TEXT[budget.state]}
              sub={`of ${formatMoney(budget.totals.budget[budgetCur], budgetCur, { whole: true })} budgeted`}
            />
          ) : (
            <Kpi
              label="Budget remaining"
              value="—"
              sub={
                <Link
                  href={`/budgets?month=${ym}`}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Set budgets
                </Link>
              }
            />
          )}
          <Kpi
            label="Savings rate"
            value={rate === null ? "—" : formatPercent(rate)}
            tone={rate !== null && rate < 0 ? "text-red-500" : undefined}
            sub={
              rate === null
                ? "No income this month"
                : `${formatMoney(saved[cur], cur, { whole: true, signed: true })} ${saved[cur] < 0 ? "short" : "saved"}`
            }
          />
        </section>

        {topInsights.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Insights</CardTitle>
              <CardAction>
                <Link href="/insights" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  All insights
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent>
              <InsightList insights={topInsights} />
            </CardContent>
          </Card>
        ) : null}

        {soon.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Upcoming bills</CardTitle>
              <CardDescription>
                {overdue ? `${overdue} overdue · ` : ""}Next {BILL_DAYS} days
              </CardDescription>
              <CardAction>
                <Link href="/recurring" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  All recurring
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent>
              <UpcomingList items={soon.slice(0, 6)} today={today} />
            </CardContent>
          </Card>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle>Income vs spending</CardTitle>
              <CardDescription>Last 12 months</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col">
              <TrendChart
                fill
                currency={cur}
                data={d.trend.map((m) => ({
                  label: shortMonth(m.ym),
                  title: formatYm(m.ym),
                  income: m.income[cur],
                  expense: m.expense[cur],
                }))}
              />
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Where it went</CardTitle>
              <CardDescription>Spending by category, {monthLabel}</CardDescription>
            </CardHeader>
            <CardContent>
              {d.slices.length ? (
                <SpendingDonut
                  currency={cur}
                  total={spent[cur]}
                  slices={d.slices.map((s) => ({
                    key: s.category ? String(s.category.id) : "other",
                    label: s.category?.name ?? "Everything else",
                    color: s.category?.color ?? "var(--chart-reference)",
                    value: s.spent[cur],
                    share: s.share,
                    href: s.category ? txnHref(s.category.id) : undefined,
                  }))}
                />
              ) : (
                <p className="text-sm text-muted-foreground">No spending this month.</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Spending pace</CardTitle>
              <CardDescription>
                {todayPoint?.budget != null && todayPoint.actual !== null
                  ? todayPoint.actual <= todayPoint.budget
                    ? `Under budget pace by ${formatMoney(todayPoint.budget - todayPoint.actual, cur, { whole: true })} on day ${todayPoint.day}`
                    : `Over budget pace by ${formatMoney(todayPoint.actual - todayPoint.budget, cur, { whole: true })} on day ${todayPoint.day}`
                  : "Cumulative spending this month"}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col">
              <PaceChart fill data={d.pace} currency={cur} monthLabel={monthLabel} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Budget vs actual</CardTitle>
              <CardDescription>Closest to their limit first</CardDescription>
              <CardAction>
                <Link
                  href={`/budgets?month=${ym}`}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  All budgets
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent>
              {budget.lines.length ? (
                <ul className="-mx-3 divide-y divide-border">
                  {[...budget.lines]
                    .sort((a, b) => urgency(b) - urgency(a))
                    .slice(0, 5)
                    .map((line) => (
                      <BudgetLineRow key={line.category.id} line={line} href={txnHref(line.category.id)} />
                    ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No budgets for {monthLabel}.{" "}
                  <Link
                    href={`/budgets?month=${ym}`}
                    className="underline underline-offset-2 hover:text-foreground"
                  >
                    Set some
                  </Link>{" "}
                  to see how each category is doing.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <Card>
            <CardHeader>
              <CardTitle>Change from {formatYm(prevYm(ym))}</CardTitle>
              <CardDescription>Spending per category, biggest moves first</CardDescription>
            </CardHeader>
            <CardContent>
              {d.changes.length ? (
                <table className="w-full text-sm">
                  <thead className="sr-only">
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col">{shortMonth(ym)}</th>
                      <th scope="col">Change from {prevLabel}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {d.changes.slice(0, 6).map((c) => {
                      const delta = c.change[cur];
                      const up = delta > 0;
                      const Icon = up ? ArrowUpRight : ArrowDownRight;
                      return (
                        <tr key={c.category.id}>
                          <th scope="row" className="py-2 text-left font-normal">
                            <Link
                              href={txnHref(c.category.id)}
                              className="flex min-w-0 items-center gap-2.5 hover:underline"
                            >
                              <CategoryIcon
                                icon={c.category.icon}
                                color={c.category.color}
                                className="size-7"
                              />
                              <span className="truncate">{c.category.name}</span>
                            </Link>
                          </th>
                          <td className="py-2 text-right tabular-nums">
                            {formatMoney(c.current[cur], cur, { whole: true })}
                          </td>
                          <td className="w-36 py-2 pl-3 text-right tabular-nums">
                            {delta === 0 ? (
                              <span className="text-muted-foreground">no change</span>
                            ) : (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-0.5",
                                  up ? "text-red-500" : "text-emerald-500",
                                )}
                              >
                                <Icon className="size-3.5" aria-hidden />
                                {formatMoney(Math.abs(delta), cur, { whole: true })}
                                <span className="sr-only">{up ? " more" : " less"}</span>
                                {c.pct !== null ? (
                                  <span className="ml-1 text-xs text-muted-foreground">
                                    {formatPercent(Math.abs(c.pct))}
                                  </span>
                                ) : (
                                  <span className="ml-1 text-xs text-muted-foreground">new</span>
                                )}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm text-muted-foreground">No spending in either month yet.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent transactions</CardTitle>
              <CardAction>
                <Link
                  href="/transactions?month=all"
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  All transactions
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent>
              {recent.length ? (
                <TransactionList
                  rows={recent}
                  lockedMonths={lockedMonths}
                  options={options}
                  defaults={defaults}
                />
              ) : (
                <p className="text-sm text-muted-foreground">Nothing yet. Press N to add a transaction.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
