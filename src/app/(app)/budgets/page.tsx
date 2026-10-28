import type { Metadata } from "next";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { BudgetBar, BudgetLineRow, STATE_TEXT, leftOrOver } from "@/components/budget-bar";
import { CategoryIcon } from "@/components/category-icon";
import { LockBanner } from "@/components/lock-banner";
import { MonthNav } from "@/components/month-nav";
import { PageHeader } from "@/components/page-header";
import { Stat } from "@/components/stat";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { budgetReport, listBudgets, spendByCategory, type BudgetReport } from "@/lib/budgets/budgets";
import { isYm, monthBounds, prevYm, todayIso, ymOf } from "@/lib/dates";
import { env } from "@/lib/env";
import { closestRate } from "@/lib/fx-rates";
import { formatMoney, minorToDecimalString } from "@/lib/money";
import { formatYm, isMonthLocked } from "@/lib/months";
import { listCategories } from "@/lib/reference/categories";
import { cn } from "@/lib/utils";
import { BudgetEditor, CopyLastMonthButton, type EditorRow } from "./budget-editor";

export const metadata: Metadata = { title: "Budgets · Finance" };

function Overview({ report }: { report: BudgetReport }) {
  const { base, secondary, totals, pace, state } = report;
  if (!state) return null;
  const budget = totals.budget[base];
  const spent = totals.budgetedSpent[base];
  const inProgress = pace.elapsedDays > 0 && pace.elapsedDays < pace.totalDays;

  let paceText: string;
  if (pace.elapsedDays === 0) paceText = "This month hasn't started yet.";
  else if (!inProgress)
    paceText = `Final: ${formatMoney(spent, base, { whole: true })} spent of ${formatMoney(budget, base, { whole: true })} budgeted.`;
  else if (spent <= pace.expected)
    paceText = `On track. Spending evenly, you'd be at ${formatMoney(pace.expected, base, { whole: true })} by day ${pace.elapsedDays} of ${pace.totalDays}.`;
  else
    paceText = `Ahead of pace. At this rate you'll spend ${formatMoney(pace.projected, base, { whole: true })} by the end of the month.`;

  return (
    <Card>
      <CardContent className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className={cn("text-2xl font-semibold tabular-nums", STATE_TEXT[state])}>
            {leftOrOver(totals.remaining[base], base)}
          </p>
          <p className="text-sm text-muted-foreground tabular-nums">
            {formatMoney(spent, base, { whole: true })} of {formatMoney(budget, base, { whole: true })}
            {secondary ? ` · ${leftOrOver(totals.remaining[secondary], secondary)}` : ""}
          </p>
        </div>
        <BudgetBar
          ratio={budget > 0 ? spent / budget : null}
          state={state}
          marker={inProgress && budget > 0 ? pace.elapsedDays / pace.totalDays : undefined}
        />
        <p className="text-sm text-muted-foreground">{paceText}</p>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Budgeted" minor={totals.budget} base={base} other={secondary} />
          <Stat label="Spent in budgets" minor={totals.budgetedSpent} base={base} other={secondary} />
          <Stat
            label="Not budgeted"
            minor={totals.unbudgetedSpent}
            base={base}
            other={secondary}
            tone={totals.unbudgetedSpent[base] > 0 ? "warn" : undefined}
          />
        </div>
      </CardContent>
    </Card>
  );
}

export default async function BudgetsPage({ searchParams }: PageProps<"/budgets">) {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const currentYm = ymOf(today);
  const param = (await searchParams).month;
  const ym = typeof param === "string" && isYm(param) ? param : currentYm;
  const base = env.BASE_CURRENCY;

  const report = budgetReport(db, ym, { base, today });
  const locked = isMonthLocked(db, ym);
  const lastMonthHasBudgets = listBudgets(db, prevYm(ym)).length > 0;
  const monthLabel = formatYm(ym);
  const txnHref = (categoryId: number) =>
    `/transactions?${new URLSearchParams({ month: ym, category: String(categoryId) })}`;

  // Editor rows: active expense categories, plus archived ones budgeted this month.
  const lastSpent = spendByCategory(db, prevYm(ym));
  const lineBy = new Map(report.lines.map((l) => [l.category.id, l]));
  const editorRows: EditorRow[] = listCategories(db)
    .filter((c) => c.kind === "expense" && (!c.archived || lineBy.has(c.id)))
    .map((c) => {
      const line = lineBy.get(c.id);
      return {
        category: { id: c.id, name: c.name, color: c.color, icon: c.icon, archived: c.archived },
        amount: line ? minorToDecimalString(line.budget).replace(/\.00$/, "") : "",
        currency: line?.currency ?? base,
        lastSpent: lastSpent.get(c.id)?.[base] ?? 0,
      };
    });

  const editor = (label: string, variant: "default" | "outline" = "default") => (
    <BudgetEditor
      ym={ym}
      monthLabel={monthLabel}
      rows={editorRows}
      base={base}
      rate={closestRate(db, monthBounds(ym).end)}
      trigger={
        <Button variant={variant}>
          <Pencil /> {label}
        </Button>
      }
    />
  );

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <PageHeader
        title="Budgets"
        description="Monthly limits per expense category. Amber at 80%, red when over."
        actions={!locked && report.lines.length ? editor("Edit budgets") : null}
      />
      <div className="grid gap-4">
        <MonthNav month={ym} currentYm={currentYm} hrefFor={(m) => `/budgets?month=${m}`} />
        {ym < currentYm ? <LockBanner ym={ym} locked={locked} /> : null}

        {report.lines.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>No budgets for {monthLabel}</CardTitle>
              <CardDescription>
                {editorRows.length === 0
                  ? "Add some expense categories first."
                  : "Set a monthly limit for the categories you want to keep an eye on."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {editorRows.length === 0 ? (
                <Link href="/settings/categories" className={buttonVariants()}>
                  Set up categories
                </Link>
              ) : locked ? (
                <p className="text-sm text-muted-foreground">Unlock the month to add budgets.</p>
              ) : (
                <>
                  {editor("Set budgets")}
                  {lastMonthHasBudgets ? (
                    <CopyLastMonthButton ym={ym} label={`Copy ${formatYm(prevYm(ym))}`} />
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        ) : (
          <>
            <Overview report={report} />
            <ul className="divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
              {report.lines.map((line) => (
                <BudgetLineRow key={line.category.id} line={line} href={txnHref(line.category.id)} />
              ))}
            </ul>
            {!locked && lastMonthHasBudgets ? (
              <CopyLastMonthButton ym={ym} label={`Fill gaps from ${formatYm(prevYm(ym))}`} />
            ) : null}
          </>
        )}

        {report.unbudgeted.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Spending without a budget</CardTitle>
              <CardDescription>Categories you spent in this month that have no limit set.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {report.unbudgeted.map(({ category, spent }) => (
                  <li key={category.id}>
                    <Link
                      href={txnHref(category.id)}
                      className="flex items-center gap-3 py-2 hover:opacity-80"
                    >
                      <CategoryIcon icon={category.icon} color={category.color} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{category.name}</span>
                      <span className="text-right text-sm tabular-nums">
                        {formatMoney(spent[base], base, { whole: true })}
                        {report.secondary ? (
                          <span className="block text-xs text-muted-foreground">
                            {formatMoney(spent[report.secondary], report.secondary, { whole: true })}
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
