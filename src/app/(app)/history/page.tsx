import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, ChevronLeft, ChevronRight, Lock, LockOpen } from "lucide-react";
import { setMonthLockAction } from "@/app/actions/months";
import { BudgetBar, STATE_TEXT } from "@/components/budget-bar";
import { CurrencyToggle } from "@/components/currency-toggle";
import { PageHeader } from "@/components/page-header";
import { Stat } from "@/components/stat";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { getDb } from "@/db";
import type { Currency } from "@/db/enums";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { loadYearMonths, parseYear, yearsWithData, type MonthSummary } from "@/lib/history/history";
import { formatMoney, otherCurrency, sumMinor } from "@/lib/money";
import { formatYm } from "@/lib/months";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "History · Finance" };

function StatusBadge({ m }: { m: MonthSummary }) {
  if (m.status === "current") return <Badge>This month</Badge>;
  if (m.status === "future") return <Badge variant="outline">Upcoming</Badge>;
  return m.locked ? (
    <Badge variant="secondary">
      <Lock aria-hidden /> Locked
    </Badge>
  ) : (
    <Badge variant="outline" className="border-amber-500/50 text-amber-500">
      <LockOpen aria-hidden /> Unlocked
    </Badge>
  );
}

function MonthTile({ m, cur, base }: { m: MonthSummary; cur: Currency; base: Currency }) {
  const dashQuery = new URLSearchParams({ month: m.ym, ...(cur !== base ? { cur } : {}) }).toString();
  const b = m.budget;
  // Budget figures exist in the viewing currency when it's the base one or a rate is known.
  const bc = cur === base || b.secondary === cur ? cur : base;
  const budgetTotal = b.totals.budget[bc];
  const budgetSpent = b.totals.budgetedSpent[bc];
  const empty = m.count === 0 && !m.budgetState;

  return (
    <li
      className={cn(
        "grid content-start gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10",
        m.status === "current" && "ring-2 ring-primary/60",
        m.status === "future" && "opacity-60",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Link href={`/?${dashQuery}`} className="font-medium hover:underline">
          {formatYm(m.ym)}
        </Link>
        <StatusBadge m={m} />
      </div>

      {empty ? (
        <p className="text-sm text-muted-foreground">No transactions</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Income</p>
              <p className="font-medium tabular-nums">{formatMoney(m.income[cur], cur, { compact: true })}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Spent</p>
              <p className="font-medium tabular-nums">
                {formatMoney(m.expense[cur], cur, { compact: true })}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Net</p>
              <p className={cn("font-medium tabular-nums", m.net[cur] < 0 && "text-red-500")}>
                {formatMoney(m.net[cur], cur, { compact: true, signed: true })}
              </p>
            </div>
          </div>
          {m.budgetState ? (
            <div className="grid gap-1.5">
              <BudgetBar ratio={budgetTotal > 0 ? budgetSpent / budgetTotal : null} state={m.budgetState} />
              <p className="text-xs text-muted-foreground tabular-nums">
                <span className={STATE_TEXT[m.budgetState]}>
                  {{ ok: "Within budget", warn: "Close to budget", over: "Over budget" }[m.budgetState]}
                </span>{" "}
                · {formatMoney(budgetSpent, bc, { whole: true })} of{" "}
                {formatMoney(budgetTotal, bc, { whole: true })}
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No budgets</p>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2 text-xs">
        <Link href={`/transactions?month=${m.ym}`} className="text-muted-foreground hover:text-foreground">
          Transactions
        </Link>
        <Link href={`/budgets?month=${m.ym}`} className="text-muted-foreground hover:text-foreground">
          Budgets
        </Link>
        {m.status === "past" ? (
          <form action={setMonthLockAction} className="ml-auto">
            <input type="hidden" name="ym" value={m.ym} />
            <input type="hidden" name="unlocked" value={m.locked ? "true" : "false"} />
            <Button
              type="submit"
              variant="ghost"
              size="xs"
              aria-label={`${m.locked ? "Unlock" : "Lock"} ${formatYm(m.ym)}`}
            >
              {m.locked ? <LockOpen aria-hidden /> : <Lock aria-hidden />}
              {m.locked ? "Unlock" : "Lock"}
            </Button>
          </form>
        ) : null}
      </div>
    </li>
  );
}

export default async function HistoryPage({ searchParams }: PageProps<"/history">) {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const params = await searchParams;
  const currentYear = Number(today.slice(0, 4));
  const year = parseYear(params.year) ?? currentYear;
  const base = env.BASE_CURRENCY;
  const cur: Currency = params.cur === "USD" || params.cur === "INR" ? params.cur : base;
  const other = otherCurrency(cur);

  const href = (y: number, c: Currency = cur) => {
    const q = new URLSearchParams();
    if (y !== currentYear) q.set("year", String(y));
    if (c !== base) q.set("cur", c);
    const s = q.toString();
    return s ? `/history?${s}` : "/history";
  };

  const months = loadYearMonths(db, year, { base, today });
  const years = [...new Set([...yearsWithData(db), currentYear])].sort((a, b) => b - a);
  const total = (pick: (m: MonthSummary) => Record<Currency, number>) => ({
    INR: sumMinor(months.map((m) => pick(m).INR)),
    USD: sumMinor(months.map((m) => pick(m).USD)),
  });
  const unlocked = months.filter((m) => m.status === "past" && !m.locked);
  const iconLink = buttonVariants({ variant: "ghost", size: "icon-sm" });

  return (
    <main className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      <PageHeader
        title="History"
        description="Every month at a glance. Past months are read-only unless you unlock them."
        actions={<CurrencyToggle cur={cur} hrefFor={(c) => href(year, c)} />}
      />
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <Link href={href(year - 1)} className={iconLink} aria-label="Previous year">
              <ChevronLeft />
            </Link>
            <h2 className="min-w-16 text-center text-lg font-semibold">{year}</h2>
            <Link href={href(year + 1)} className={iconLink} aria-label="Next year">
              <ChevronRight />
            </Link>
          </div>
          <Link
            href={`/history/${year}${cur !== base ? `?cur=${cur}` : ""}`}
            className={buttonVariants({ variant: "outline" })}
          >
            <BarChart3 /> {year} summary
          </Link>
        </div>

        {years.length > 1 ? (
          <nav aria-label="Years" className="flex flex-wrap gap-1">
            {years.map((y) => (
              <Link
                key={y}
                href={href(y)}
                aria-current={y === year ? "page" : undefined}
                className="rounded-full px-3 py-1 text-sm text-muted-foreground ring-1 ring-border hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
              >
                {y}
              </Link>
            ))}
          </nav>
        ) : null}

        <div className="grid grid-cols-3 gap-2">
          <Stat label={`Income ${year}`} minor={total((m) => m.income)} base={cur} other={other} />
          <Stat label={`Spent ${year}`} minor={total((m) => m.expense)} base={cur} other={other} />
          <Stat
            label="Saved"
            minor={total((m) => m.net)}
            base={cur}
            other={other}
            tone={total((m) => m.net)[cur] < 0 ? "bad" : "good"}
          />
        </div>

        {unlocked.length ? (
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
            <LockOpen className="mr-1.5 inline size-4 align-[-3px] text-amber-500" aria-hidden />
            {unlocked.map((m) => formatYm(m.ym)).join(", ")} {unlocked.length === 1 ? "is" : "are"} unlocked
            for editing. Lock {unlocked.length === 1 ? "it" : "them"} again when you&apos;re done.
          </p>
        ) : null}

        <ul aria-label={`Months of ${year}`} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {months.map((m) => (
            <MonthTile key={m.ym} m={m} cur={cur} base={base} />
          ))}
        </ul>
      </div>
    </main>
  );
}
