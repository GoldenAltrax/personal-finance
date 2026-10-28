import type { Metadata } from "next";
import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { CurrencyToggle } from "@/components/currency-toggle";
import { Kpi } from "@/components/kpi";
import { PageHeader } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import type { Currency } from "@/db/enums";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { formatDue, formatPercent } from "@/lib/format";
import { latestRate } from "@/lib/fx-rates";
import { formatMoney, otherCurrency } from "@/lib/money";
import { listRules } from "@/lib/recurring/recurring";
import { summarizeSubscriptions, SOON_DAYS, type SubscriptionItem } from "@/lib/recurring/subscriptions";
import { cn } from "@/lib/utils";
import { loadTxnOptions } from "../../transactions/options";
import type { TxnOptions } from "../../transactions/types";
import { RecurringTabs } from "../recurring-tabs";
import { RuleDialog } from "../rule-dialog";

export const metadata: Metadata = { title: "Subscriptions · Finance" };

const CYCLE = { weekly: "week", monthly: "month", yearly: "year" } as const;

/** "₹649 / month", "$20 / 3 months". */
function billing(i: SubscriptionItem) {
  const { amountMinor, currency, frequency, interval } = i.rule;
  const unit = CYCLE[frequency];
  return `${formatMoney(amountMinor, currency)} / ${interval === 1 ? unit : `${interval} ${unit}s`}`;
}

/** An amount in the viewing currency, falling back to the item's own currency without a rate. */
function amount(values: Record<Currency, number | null>, cur: Currency, own: Currency) {
  const v = values[cur];
  return v === null ? formatMoney(values[own]!, own, { whole: true }) : formatMoney(v, cur, { whole: true });
}

function Row({
  item,
  cur,
  today,
  options,
}: {
  item: SubscriptionItem;
  cur: Currency;
  today: string;
  options: TxnOptions;
}) {
  const { rule } = item;
  return (
    <li className={cn("flex items-center gap-3 py-3", !rule.active && "opacity-60")}>
      <CategoryIcon icon={rule.category.icon} color={rule.category.color} />
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="truncate text-sm font-medium">{rule.name}</p>
        <p className="text-xs text-muted-foreground">
          {billing(item)} ·{" "}
          {rule.active ? (
            <span className={cn(item.renewsSoon && "font-medium text-amber-500")}>
              renews{" "}
              {formatDue(rule.nextRunDate, today).replace(/^(Today|Tomorrow)$/, (w) => w.toLowerCase())}
            </span>
          ) : (
            "paused"
          )}
        </p>
        {rule.active ? (
          <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-series-income" style={{ width: `${item.share * 100}%` }} />
          </div>
        ) : null}
      </div>
      {/* Fixed width so the share bars line up across rows. */}
      <div className="w-32 shrink-0 text-right tabular-nums sm:w-36">
        <p className="text-sm font-medium">
          {amount(item.monthly, cur, rule.currency)}
          <span className="text-xs font-normal text-muted-foreground"> /mo</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {amount(item.yearly, cur, rule.currency)} /yr
          {rule.active ? ` · ${formatPercent(item.share)}` : ""}
        </p>
      </div>
      <RuleDialog
        rule={rule}
        options={options}
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${rule.name}`}>
            <Pencil />
          </Button>
        }
      />
    </li>
  );
}

export default async function SubscriptionsPage({ searchParams }: PageProps<"/recurring/subscriptions">) {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const base = env.BASE_CURRENCY;
  const sp = await searchParams;
  const cur: Currency = sp.cur === "USD" || sp.cur === "INR" ? sp.cur : base;
  const other = otherCurrency(cur);
  const rate = latestRate(db)?.usdInrMicro ?? null;
  const s = summarizeSubscriptions(listRules(db), { today, rate, sortBy: cur });
  const { options } = loadTxnOptions(db, today);
  const subscriptionsCategory = options.categories.find(
    (c) => c.kind === "expense" && !c.archived && c.name.toLowerCase() === "subscriptions",
  );
  const add = (
    <RuleDialog
      options={options}
      defaultSubscription
      defaultCategoryId={subscriptionsCategory?.id}
      trigger={
        <Button>
          <Plus /> Add subscription
        </Button>
      }
    />
  );
  const total = (period: "monthly" | "yearly") => {
    const t = s.totals[period];
    return t[cur] === null ? "—" : formatMoney(t[cur]!, cur, { whole: true });
  };
  const totalOther = (period: "monthly" | "yearly") => {
    const t = s.totals[period][other];
    return t === null ? undefined : formatMoney(t, other, { whole: true });
  };

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <PageHeader
        title="Subscriptions"
        description="What your subscriptions cost per month and per year, whatever their billing cycle."
        actions={
          <>
            <CurrencyToggle
              cur={cur}
              hrefFor={(c) => `/recurring/subscriptions${c !== base ? `?cur=${c}` : ""}`}
            />
            {options.categories.length ? add : null}
          </>
        }
      />
      <RecurringTabs current="/recurring/subscriptions" />

      {s.active.length + s.paused.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No subscriptions yet</CardTitle>
            <CardDescription>
              Add one here, or tick &ldquo;This is a subscription&rdquo; on any recurring item. Fixed-price
              ones can be added to your transactions automatically each time they renew.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {options.categories.length ? (
              add
            ) : (
              <Link href="/settings/categories" className={buttonVariants()}>
                Set up categories
              </Link>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          <section aria-label="Subscription totals" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Kpi label="Per month" value={total("monthly")} sub={totalOther("monthly")} />
            <Kpi label="Per year" value={total("yearly")} sub={totalOther("yearly")} />
            <div className="col-span-2 sm:col-span-1">
              <Kpi
                label="Active"
                value={String(s.totals.count)}
                sub={
                  s.renewingSoon
                    ? `${s.renewingSoon} renewing in the next ${SOON_DAYS} days`
                    : `None renewing in the next ${SOON_DAYS} days`
                }
              />
            </div>
          </section>
          {rate === null && s.active.some((i) => i.rule.currency !== cur) ? (
            <p className="text-sm text-muted-foreground">
              Some subscriptions are in another currency and no exchange rate is saved yet, so totals
              can&apos;t be shown. Add one under Settings → Exchange rates.
            </p>
          ) : null}

          {s.active.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Active</CardTitle>
                <CardDescription>Most expensive first · share of the yearly total</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-border">
                  {s.active.map((i) => (
                    <Row key={i.rule.id} item={i} cur={cur} today={today} options={options} />
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {s.paused.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Paused</CardTitle>
                <CardDescription>Not counted in the totals. Resume them from All recurring.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-border">
                  {s.paused.map((i) => (
                    <Row key={i.rule.id} item={i} cur={cur} today={today} options={options} />
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </main>
  );
}
