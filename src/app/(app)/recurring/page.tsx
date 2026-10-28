import type { Metadata } from "next";
import Link from "next/link";
import { BellRing, Pause, Pencil, Play, Plus, Repeat } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { formatDate, formatDue } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { listRules, scheduleOf, upcoming, type RuleView } from "@/lib/recurring/recurring";
import { describeSchedule } from "@/lib/recurring/schedule";
import { cn } from "@/lib/utils";
import { loadTxnOptions } from "../transactions/options";
import type { TxnOptions } from "../transactions/types";
import { setRuleActiveAction } from "./actions";
import { RecurringTabs } from "./recurring-tabs";
import { RuleDialog } from "./rule-dialog";
import { UpcomingList } from "./upcoming-list";

export const metadata: Metadata = { title: "Recurring · Finance" };

const UPCOMING_DAYS = 30;

function status(rule: RuleView, today: string): { label: string; tone?: string } {
  if (!rule.active) return rule.endDate && rule.endDate < today ? { label: "Ended" } : { label: "Paused" };
  return {
    label: `Next: ${formatDue(rule.nextRunDate, today)}`,
    tone: rule.nextRunDate < today && !rule.autoPost ? "text-red-500" : undefined,
  };
}

function RuleRow({ rule, today, options }: { rule: RuleView; today: string; options: TxnOptions }) {
  const s = status(rule, today);
  return (
    <li className={cn("flex items-center gap-3 py-2.5", !rule.active && "opacity-60")}>
      <CategoryIcon icon={rule.category.icon} color={rule.category.color} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
          {rule.name}
          {rule.autoPost ? (
            <Repeat className="size-3.5 shrink-0 text-muted-foreground" aria-label="Added automatically" />
          ) : (
            <BellRing className="size-3.5 shrink-0 text-muted-foreground" aria-label="Reminder" />
          )}
          {rule.isSubscription ? (
            <Badge variant="secondary" className="h-4 px-1.5 text-[0.65rem]">
              subscription
            </Badge>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {describeSchedule(scheduleOf(rule))}
          {rule.endDate ? `, until ${formatDate(rule.endDate)}` : ""} ·{" "}
          <span className={s.tone}>{s.label}</span>
        </p>
      </div>
      <p className={cn("text-sm font-medium tabular-nums", rule.kind === "income" && "text-emerald-500")}>
        {rule.kind === "income" ? "+" : ""}
        {formatMoney(rule.amountMinor, rule.currency)}
      </p>
      <div className="flex items-center">
        <form action={setRuleActiveAction}>
          <input type="hidden" name="id" value={rule.id} />
          <input type="hidden" name="active" value={rule.active ? "false" : "true"} />
          <Button
            type="submit"
            variant="ghost"
            size="icon-sm"
            aria-label={`${rule.active ? "Pause" : "Resume"} ${rule.name}`}
            title={rule.active ? "Pause" : "Resume"}
          >
            {rule.active ? <Pause /> : <Play />}
          </Button>
        </form>
        <RuleDialog
          rule={rule}
          options={options}
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${rule.name}`}>
              <Pencil />
            </Button>
          }
        />
      </div>
    </li>
  );
}

export default async function RecurringPage() {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const rules = listRules(db);
  const { options } = loadTxnOptions(db, today);
  const soon = upcoming(rules, { today, days: UPCOMING_DAYS });
  const addButton = (
    <RuleDialog
      options={options}
      trigger={
        <Button>
          <Plus /> Add recurring
        </Button>
      }
    />
  );

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <PageHeader
        title="Recurring"
        description="Bills, income and subscriptions that repeat. Fixed amounts are added on their due date; reminders wait for you."
        actions={options.categories.length ? addButton : null}
      />
      <RecurringTabs current="/recurring" />
      {options.categories.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Add categories first</CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/settings/categories" className={buttonVariants()}>
              Set up categories
            </Link>
          </CardContent>
        </Card>
      ) : rules.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Nothing recurring yet</CardTitle>
            <CardDescription>
              Add rent, salary, subscriptions or bills. Fixed amounts are added for you on the day; for bills
              that vary, you get a reminder and confirm the amount.
            </CardDescription>
          </CardHeader>
          <CardContent>{addButton}</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Coming up</CardTitle>
              <CardDescription>Next {UPCOMING_DAYS} days, plus anything overdue</CardDescription>
            </CardHeader>
            <CardContent>
              {soon.length ? (
                <UpcomingList items={soon} today={today} />
              ) : (
                <p className="text-sm text-muted-foreground">Nothing due in the next {UPCOMING_DAYS} days.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>All recurring</CardTitle>
              <CardDescription>
                {rules.filter((r) => r.active).length} active · pausing skips anything that falls due while
                paused
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {rules.map((r) => (
                  <RuleRow key={r.id} rule={r} today={today} options={options} />
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      )}
    </main>
  );
}
