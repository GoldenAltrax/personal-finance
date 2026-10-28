import type { Metadata } from "next";
import { Pencil, Plus, Wallet } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { CurrencyToggle } from "@/components/currency-toggle";
import { Kpi } from "@/components/kpi";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import type { Currency } from "@/db/enums";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { formatDate, formatPercent } from "@/lib/format";
import { latestRate } from "@/lib/fx-rates";
import {
  listContributions,
  listGoals,
  type Contribution,
  type GoalStatus,
  type GoalView,
} from "@/lib/goals/goals";
import { convert, formatMoney, otherCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import { GoalDialog, MoneyDialog } from "./goal-dialogs";
import { SavingsTabs } from "./savings-tabs";

export const metadata: Metadata = { title: "Savings · Finance" };

const STATUS: Record<GoalStatus, { label: string; className: string }> = {
  complete: { label: "Reached", className: "border-emerald-500/50 text-emerald-500" },
  "on-track": { label: "On track", className: "border-emerald-500/50 text-emerald-500" },
  behind: { label: "Behind", className: "border-amber-500/50 text-amber-500" },
  overdue: { label: "Past target date", className: "border-red-500/50 text-red-500" },
  open: { label: "No target date", className: "text-muted-foreground" },
};

const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

function GoalCard({
  goal,
  history,
  rate,
  today,
  base,
}: {
  goal: GoalView;
  history: Contribution[];
  rate: number | null;
  today: string;
  base: Currency;
}) {
  const p = goal.progress;
  const status = STATUS[p.status];
  const other = otherCurrency(goal.currency);
  return (
    <li
      className={cn(
        "grid content-start gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10",
        goal.archived && "opacity-70",
      )}
    >
      <div className="flex items-start gap-3">
        <CategoryIcon icon={goal.icon} color={goal.color} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{goal.name}</p>
          <p className="text-xs text-muted-foreground">
            {goal.deadline ? `By ${formatDate(goal.deadline)}` : "No target date"}
          </p>
        </div>
        {/* Open-ended goals already say "No target date" under the name. */}
        {p.status === "open" ? null : (
          <Badge variant="outline" className={status.className}>
            {status.label}
          </Badge>
        )}
      </div>

      <div className="grid gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xl font-semibold">{formatMoney(p.saved, goal.currency, { whole: true })}</p>
          <p className="text-sm text-muted-foreground tabular-nums">
            of {formatMoney(goal.targetMinor, goal.currency, { whole: true })} · {formatPercent(p.ratio)}
          </p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className="h-full rounded-full"
            style={{ width: `${p.ratio * 100}%`, backgroundColor: goal.color }}
          />
        </div>
        {rate !== null ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            ≈ {formatMoney(convert(p.saved, goal.currency, other, rate), other, { whole: true })} of{" "}
            {formatMoney(convert(goal.targetMinor, goal.currency, other, rate), other, { whole: true })}
          </p>
        ) : null}
      </div>

      <p className="text-sm">
        {p.status === "complete"
          ? "Target reached."
          : p.perMonthNeeded !== null
            ? `${formatMoney(p.remaining, goal.currency, { whole: true })} to go: save ${formatMoney(p.perMonthNeeded, goal.currency, { whole: true })} a month to make it.`
            : `${formatMoney(p.remaining, goal.currency, { whole: true })} to go.`}
        {p.projectedDate && p.status !== "complete" ? (
          <span className="block text-xs text-muted-foreground">
            At your recent pace you&apos;ll get there by{" "}
            {MONTH_YEAR.format(new Date(`${p.projectedDate}T00:00:00Z`))}.
          </span>
        ) : null}
      </p>

      <div className="flex gap-2 border-t border-border pt-3">
        {goal.archived ? null : (
          <MoneyDialog
            goal={goal}
            history={history}
            today={today}
            trigger={
              <Button size="sm" variant="outline">
                <Wallet /> Add money
              </Button>
            }
          />
        )}
        <GoalDialog
          goal={goal}
          baseCurrency={base}
          trigger={
            <Button size="sm" variant="ghost" aria-label={`Edit ${goal.name}`}>
              <Pencil /> Edit
            </Button>
          }
        />
      </div>
    </li>
  );
}

export default async function SavingsPage({ searchParams }: PageProps<"/savings">) {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const base = env.BASE_CURRENCY;
  const sp = await searchParams;
  const cur: Currency = sp.cur === "USD" || sp.cur === "INR" ? sp.cur : base;
  const rate = latestRate(db)?.usdInrMicro ?? null;
  const all = listGoals(db, today);
  const active = all.filter((g) => !g.archived);
  const archived = all.filter((g) => g.archived);
  const historyOf = (g: GoalView) => (g.archived ? [] : listContributions(db, g.id, 20));

  // Totals in the viewing currency; goals in the other currency need a rate.
  const inCur = (minor: number, from: Currency) =>
    from === cur ? minor : rate === null ? null : convert(minor, from, cur, rate);
  const totalOf = (pick: (g: GoalView) => number) => {
    let total = 0;
    for (const g of active) {
      const v = inCur(pick(g), g.currency);
      if (v === null) return null;
      total += v;
    }
    return total;
  };
  const saved = totalOf((g) => g.progress.saved);
  const target = totalOf((g) => g.targetMinor);
  const newGoal = (
    <GoalDialog
      baseCurrency={base}
      trigger={
        <Button>
          <Plus /> New goal
        </Button>
      }
    />
  );

  return (
    <main className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <PageHeader
        title="Savings goals"
        description="Put money aside for things that matter. Goal money is tracked separately from your spending."
        actions={
          <>
            <CurrencyToggle cur={cur} hrefFor={(c) => `/savings${c !== base ? `?cur=${c}` : ""}`} />
            {newGoal}
          </>
        }
      />

      <SavingsTabs current="/savings" />
      {all.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No goals yet</CardTitle>
            <CardDescription>
              An emergency fund, a trip, a new laptop. Set a target and an optional date, then add money as
              you save to see whether you&apos;re on track.
            </CardDescription>
          </CardHeader>
          <CardContent>{newGoal}</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {active.length ? (
            <section aria-label="Totals" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Kpi label="Saved" value={saved === null ? "—" : formatMoney(saved, cur, { whole: true })} />
              <Kpi
                label="Targets"
                value={target === null ? "—" : formatMoney(target, cur, { whole: true })}
              />
              <div className="col-span-2 sm:col-span-1">
                <Kpi
                  label="Overall"
                  value={saved !== null && target ? formatPercent(Math.min(saved / target, 1)) : "—"}
                  sub={`${active.filter((g) => g.progress.status === "complete").length} of ${active.length} goals reached`}
                />
              </div>
            </section>
          ) : null}
          <ul aria-label="Goals" className="grid gap-3 sm:grid-cols-2">
            {active.map((g) => (
              <GoalCard key={g.id} goal={g} history={historyOf(g)} rate={rate} today={today} base={base} />
            ))}
          </ul>
          {archived.length ? (
            <section className="grid gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">Archived</h2>
              <ul aria-label="Archived goals" className="grid gap-3 sm:grid-cols-2">
                {archived.map((g) => (
                  <GoalCard
                    key={g.id}
                    goal={g}
                    history={historyOf(g)}
                    rate={rate}
                    today={today}
                    base={base}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}
